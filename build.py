import re, os, sys, hashlib
from datetime import datetime

BASE = os.path.dirname(os.path.abspath(__file__))

def read(rel):
    with open(os.path.join(BASE, rel), encoding='utf-8') as f:
        return f.read()

def main():
    tpl = read('_src/template.html')
    parts = {
        'CSS': read('_src/styles.css'),
        'THREE': read('_vendor/three.min.js'),
        'DATA': read('_src/data.js'),
        'STORY': read('_src/story.js'),
        'LOCAL': read('_src/local.js'),
        'WORLD': read('_src/world.js'),
        'MODELS': read('_src/models-preview.js'),
        'VARIANTS': read('_src/models-variants.js'),
        'STYLEB': read('_src/models-enemy-b.js'),
        'AMBIENT': read('_src/ambient.js'),
        'ANIME': read('_vendor/anime.min.js'),
        'MOTION': read('_src/motion.js'),
        'GAME': read('_src/game.js'),
    }
    for k in ('THREE', 'DATA', 'STORY', 'LOCAL', 'MODELS', 'VARIANTS', 'STYLEB', 'AMBIENT', 'ANIME', 'WORLD', 'MOTION', 'GAME'):
        if '</script' in parts[k].lower():
            sys.exit('ERROR: %s contains </script>' % k)

    def repl(m):
        return parts[m.group(1)]

    out = re.sub(r'/\*__(CSS|THREE|DATA|STORY|LOCAL|MODELS|VARIANTS|STYLEB|AMBIENT|ANIME|WORLD|MOTION|GAME)__\*/', repl, tpl)

# build stamp: the source and time of this build, visible in the HTML head
    stamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    digest = hashlib.sha256(''.join(parts[k] for k in ('CSS', 'DATA', 'WORLD', 'MOTION', 'GAME', 'STYLEB')).encode('utf-8')).hexdigest()[:12]
    out = out.replace('<head>', '<head>\n<!-- build: %s | src: %s -->' % (stamp, digest), 1)

    # BQ_OUT lets a build land in a scratch folder instead of the publish
    # targets. Two agents editing different source files at the same time would
    # otherwise race on index.html and site/index.html, and the loser would
    # measure a build that is not the one it edited. With BQ_OUT set, the
    # scratch copy is the only thing written, and the shared build is left
    # alone until the real build runs.
    out_dir = os.environ.get('BQ_OUT')
    if out_dir:
        out_dir = os.path.abspath(out_dir)
        os.makedirs(os.path.join(out_dir, 'site'), exist_ok=True)
        path = os.path.join(out_dir, 'index.html')
        with open(path, 'w', encoding='utf-8') as f:
            f.write(out)
        print('built %s  %.1f KB' % (path, os.path.getsize(path) / 1024))
        site_path = os.path.join(out_dir, 'site', 'index.html')
        with open(site_path, 'w', encoding='utf-8') as f:
            f.write(out)
        print('synced %s  %.1f KB' % (site_path, os.path.getsize(site_path) / 1024))
        return

    path = os.path.join(BASE, 'index.html')
    with open(path, 'w', encoding='utf-8') as f:
        f.write(out)
    print('built %s  %.1f KB' % (path, os.path.getsize(path) / 1024))

    # keep the publish folder (site/) in sync so deployments always ship the latest build
    site_dir = os.path.join(BASE, 'site')
    os.makedirs(site_dir, exist_ok=True)
    site_path = os.path.join(site_dir, 'index.html')
    with open(site_path, 'w', encoding='utf-8') as f:
        f.write(out)
    print('synced %s  %.1f KB' % (site_path, os.path.getsize(site_path) / 1024))

if __name__ == '__main__':
    main()
