"""Local creative documents and listening regions. Separate DB; no changes to generated audio."""
from __future__ import annotations

import json
import re
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, model_validator

from yue2_studio.jobs import Conflict, NotFound


class Brief(BaseModel):
    model_config = ConfigDict(extra="forbid")
    theme: str = Field(default="", max_length=2000)
    speaker: str = Field(default="", max_length=1000)
    moment: str = Field(default="", max_length=1000)
    image: str = Field(default="", max_length=1000)
    story: str = Field(default="", max_length=8000)
    constraints: str = Field(default="", max_length=4000)
    arrangement: str = Field(default="", max_length=2000)


class Content(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="", max_length=200)
    style: str = Field(default="", max_length=20000)
    lyrics: str = Field(default="", max_length=20000)
    brief: Brief = Field(default_factory=Brief)


class SaveDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    content: Content


class Checkpoint(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    label: str = Field(default="手动保存", min_length=1, max_length=120)


class Region(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    name: str = Field(min_length=1, max_length=80)
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    note: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def ordered(self):
        if self.end <= self.start:
            raise ValueError("结束时间必须晚于开始时间")
        return self


class Listening(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    regions: list[Region] = Field(default_factory=list, max_length=200)


@contextmanager
def connection(data_dir: Path):
    data_dir.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(data_dir / "notebook.sqlite", timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript("""
          CREATE TABLE IF NOT EXISTS drafts (
            id TEXT PRIMARY KEY, content TEXT NOT NULL, revision INTEGER NOT NULL,
            updated REAL NOT NULL);
          CREATE TABLE IF NOT EXISTS versions (
            id TEXT PRIMARY KEY, draft_id TEXT NOT NULL, content TEXT NOT NULL,
            label TEXT NOT NULL, created REAL NOT NULL);
          CREATE INDEX IF NOT EXISTS versions_draft ON versions(draft_id, created);
          CREATE TABLE IF NOT EXISTS listening (
            id TEXT PRIMARY KEY, content TEXT NOT NULL, revision INTEGER NOT NULL);
        """)
        with conn:
            yield conn
    finally:
        conn.close()


def _id(value: str):
    if not re.fullmatch(r"[a-f0-9]{32}", value):
        raise NotFound("文档不存在")


def _document(row):
    return {"id": row["id"], "content": json.loads(row["content"]),
            "revision": row["revision"], "updated": row["updated"]}


def _version(conn, draft_id, content, label):
    conn.execute("INSERT INTO versions VALUES (?,?,?,?,?)",
                 (uuid.uuid4().hex, draft_id, content, label, time.time()))


def create(data_dir: Path, content: Content):
    ident = uuid.uuid4().hex
    with connection(data_dir) as conn:
        text = content.model_dump_json()
        conn.execute("INSERT INTO drafts VALUES (?,?,?,?)", (ident, text, 1, time.time()))
        _version(conn, ident, text, "初始草稿")
        return _document(conn.execute("SELECT * FROM drafts WHERE id=?", (ident,)).fetchone())


def list_drafts(data_dir: Path):
    with connection(data_dir) as conn:
        return [{"id": r["id"], "title": json.loads(r["content"])["title"], "updated": r["updated"]}
                for r in conn.execute("SELECT * FROM drafts ORDER BY updated DESC")]


def get(data_dir: Path, ident: str):
    _id(ident)
    with connection(data_dir) as conn:
        row = conn.execute("SELECT * FROM drafts WHERE id=?", (ident,)).fetchone()
        if row is None:
            raise NotFound("草稿不存在")
        doc = _document(row)
        doc["versions"] = [{**dict(r), "content": json.loads(r["content"])} for r in conn.execute(
            "SELECT id,content,label,created FROM versions WHERE draft_id=? ORDER BY created DESC", (ident,))]
        return doc


def save(data_dir: Path, ident: str, body: SaveDraft):
    _id(ident)
    with connection(data_dir) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM drafts WHERE id=?", (ident,)).fetchone()
        if row is None:
            raise NotFound("草稿不存在")
        if row["revision"] != body.revision:
            raise Conflict("另一页面已修改草稿。当前修改仍保留在浏览器；请另存为新草稿。")
        text = body.content.model_dump_json()
        if text != row["content"]:
            last = conn.execute("SELECT created FROM versions WHERE draft_id=? ORDER BY created DESC LIMIT 1",
                                (ident,)).fetchone()
            if last is None or time.time() - last["created"] >= 60:
                _version(conn, ident, row["content"], "自动留档")
            conn.execute("UPDATE drafts SET content=?,revision=revision+1,updated=? WHERE id=?",
                         (text, time.time(), ident))
        return _document(conn.execute("SELECT * FROM drafts WHERE id=?", (ident,)).fetchone())


def checkpoint(data_dir: Path, ident: str, body: Checkpoint):
    _id(ident)
    with connection(data_dir) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM drafts WHERE id=?", (ident,)).fetchone()
        if row is None:
            raise NotFound("草稿不存在")
        if row["revision"] != body.revision:
            raise Conflict("草稿已更新，请先保存当前修改")
        _version(conn, ident, row["content"], body.label)


def listening(data_dir: Path, ident: str, body: Listening | None = None, *, duration: float = 0):
    _id(ident)
    with connection(data_dir) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM listening WHERE id=?", (ident,)).fetchone()
        revision = row["revision"] if row else 0
        if body is not None:
            if body.revision != revision:
                raise Conflict("另一页面已更新听评，请重新打开后再编辑")
            if any(r.end > duration + 0.001 for r in body.regions):
                raise ValueError("片段超出歌曲时长")
            revision += 1
            content = json.dumps([r.model_dump() for r in body.regions], ensure_ascii=False)
            conn.execute("INSERT OR REPLACE INTO listening VALUES (?,?,?)", (ident, content, revision))
        return {"revision": revision, "regions": ([r.model_dump() for r in body.regions] if body is not None
                                                 else json.loads(row["content"]) if row else [])}
