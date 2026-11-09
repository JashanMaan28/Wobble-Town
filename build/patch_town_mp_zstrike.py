"""Wobble Town: rename Laser Arena to Wobble Strike everywhere it's shown (runs after the other patches that match the old text)."""
import os
here = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(here, 'town_template.html')
s = open(p, encoding='utf-8').read()
def sub(a, b, n=1):
    global s
    c = s.count(a); assert c == n, (c, a[:110]); s = s.replace(a, b)
sub("signTex('LASER ARENA', 'PRESS E TO PLAY', '#ff4b2b')", "signTex('WOBBLE STRIKE', 'PRESS E TO PLAY', '#ff4b2b')")
sub("signTex('LASER ARENA', '', '#15151c', '#ff4b2b')", "signTex('WOBBLE STRIKE', '', '#15151c', '#ff4b2b')")
sub("text: 'Play', obj: 'Laser Arena', act: () => openLobby() }", "text: 'Play', obj: 'Wobble Strike', act: () => openLobby() }")
sub("['Laser Arena', 'Pixel Arcade → cabinet at the back → <kbd>E</kbd>']", "['Wobble Strike', 'Pixel Arcade → cabinet at the back → <kbd>E</kbd>']")
sub("'LASER ARENA · SOCCER'", "'STRIKE · SOCCER'")
sub("first person and the Laser Arena all use this", "first person and Wobble Strike all use this")
s = s.replace("arena: 'Laser Arena'", "arena: 'Wobble Strike'")
s = s.replace("'Leave Arena'", "'Leave Match'")
open(p, 'w', encoding='utf-8').write(s)
print('renamed')
