"""Wobble Town: auto-updates from the server (version.json + the newest wobble-town.html)."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
rd = lambda n: open(os.path.join(here, n), encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:110]); s = s.replace(a, b)

# Boot: runs before anything else. If a newer build was saved earlier, stop this page right here
# (the rest of the file becomes inert text) and start the saved one instead.
BOOT = r"""<script>
(function () {
    var BUILD = /*BUILD*/0, K = 'wobbleTown.update.';
    try {
        if (/[?&]noupdate\b/.test(location.search) || !BUILD) return;
        var b = +localStorage.getItem(K + 'build') || 0, data = b > BUILD && localStorage.getItem(K + 'html');
        if (b && b < BUILD) { localStorage.removeItem(K + 'html'); localStorage.removeItem(K + 'build'); return; }   // this file is newer
        if (!data || !window.DecompressionStream) return;
        document.write('<plaintext style="display:none">');
        var raw = atob(data), bytes = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text().then(function (html) {
            if (html.indexOf('const BUILD = ' + b + ';') < 0) throw new Error('bad update');
            html = html.replace('<head>', '<head><script>window.__WT_BOOTED_UPDATE__=' + b + ';<\/script>');
            document.open(); document.write(html); document.close();
        }).catch(function () { localStorage.removeItem(K + 'html'); localStorage.removeItem(K + 'build'); location.reload(); });
    } catch (e) { /* storage blocked: just run this file */ }
})();
</script>
"""
sub("    <title>Wobble Town</title>\n", "    <title>Wobble Town</title>\n" + BOOT)
sub("// =====================================================================\n//  MAIN LOOP", rd('update_js.txt') + "\n// =====================================================================\n//  MAIN LOOP")
sub('<div id="toast"></div>', '<div id="updBanner" class="hidden"></div>\n<div id="toast"></div>')
sub("        /* title + loading */", """        /* ---------- updates ---------- */
        #updBanner { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 80; display: flex; align-items: center; gap: 10px; padding: 9px 12px 9px 16px; border-radius: 14px; background: rgba(25,27,29,0.95); border: 1.5px solid #3bd97a; box-shadow: 0 8px 30px rgba(0,0,0,0.4); font-size: 0.85rem; max-width: 94vw; }
        #updBanner span { color: var(--sub); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 300px; }
        #updBanner button { background: #3bd97a; color: #0d1f14; font-weight: 800; border-radius: 9px; padding: 6px 12px; }
        #updBanner button.ghost { background: rgba(255,255,255,0.12); color: #fff; }
        /* title + loading */""")
# settings row
sub("        ${mpSettingsHtml()}`;", "        ${mpSettingsHtml()}\n        ${updSettingsHtml()}`;")
sub("    mpSettingsBind();\n}", "    mpSettingsBind();\n    updSettingsBind();\n}")
# tell the server which build we run (handy when friends are on different versions)
sub("        ws.onopen = () => { this.send({ t: 'hello', name: myAvatar.name, user: myAvatar.user, av: myAvatar }); };",
    "        ws.onopen = () => { this.send({ t: 'hello', name: myAvatar.name, user: myAvatar.user, av: myAvatar, build: BUILD }); };")
open(p, 'w', encoding='utf-8').write(s)
print('patched updates')
