"""Run using runtime/seed-vc-venv/bin/python; download once, then work offline."""
import hashlib
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'models' / 'seed-vc'
DEST.mkdir(parents=True, exist_ok=True)
os.environ['HF_HUB_CACHE'] = str(DEST / 'checkpoints')
os.environ['TORCH_HOME'] = str(DEST / 'torch')
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'

from huggingface_hub import hf_hub_download, snapshot_download  # noqa: E402

PINS = {
    'Plachta/Seed-VC': '257283f9f41585055e8f858fba4fd044e5caed6e',
    'lj1995/VoiceConversionWebUI': 'e6d0c1a17da07c33557852f9dfa2bd44cc75737d',
    'funasr/campplus': 'e4b6ede7ce16997aff4ae69fbca1f0175e2afede',
    'openai/whisper-small': '973afd24965f72e36ca33b3055d56a652f456b4d',
    'nvidia/bigvgan_v2_44khz_128band_512x': '95a9d1dcb12906c03edd938d77b9333d6ded7dfb',
}
revisions = {}
files = []


def get(repo, name):
    rev = revisions.setdefault(repo, PINS[repo])
    print(f'Download {repo}/{name}', flush=True)
    path = Path(hf_hub_download(repo, name, revision=rev, cache_dir=DEST / 'checkpoints'))
    files.append(path)
    return path


config = get('Plachta/Seed-VC', 'config_dit_mel_seed_uvit_whisper_base_f0_44k.yml')
checkpoint = get('Plachta/Seed-VC', 'DiT_seed_v2_uvit_whisper_base_f0_44k_bigvgan_pruned_ft_ema_v2.pth')
get('lj1995/VoiceConversionWebUI', 'rmvpe.pt')
get('funasr/campplus', 'campplus_cn_common.bin')
import yaml  # noqa: E402

cfg = yaml.safe_load(config.read_text())
for repo in [cfg['model_params']['speech_tokenizer']['name'], cfg['model_params']['vocoder']['name']]:
    rev = PINS[repo]
    revisions[repo] = rev
    print(f'Download {repo}@{rev}', flush=True)
    path = Path(snapshot_download(repo, revision=rev, cache_dir=DEST / 'checkpoints',
                                 allow_patterns=['*.json', '*.safetensors', '*.bin', '*.pt', '*.md'],
                                 ignore_patterns=['*optimizer*', 'training*', '*3msteps*',
                                                  'pytorch_model.bin']))
    files.extend(p for p in path.iterdir() if p.is_file())

from demucs.pretrained import get_model  # noqa: E402

print('Download Demucs htdemucs', flush=True)
get_model('htdemucs')
files.extend((DEST / 'torch' / 'hub' / 'checkpoints').glob('*'))
manifest = {'upstream_revision': (ROOT / 'vendor/seed-vc/UPSTREAM_REVISION').read_text().strip(),
            'revisions': revisions, 'checkpoint': str(checkpoint), 'config': str(config),
            'files': []}
for path in files:
    sha = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            sha.update(block)
    manifest['files'].append({'path': str(path.relative_to(DEST)), 'size': path.stat().st_size,
                              'sha256': sha.hexdigest()})
(DEST / 'ready.json').write_text(json.dumps(manifest, indent=2))
print('All voice models downloaded and hashed.', flush=True)
