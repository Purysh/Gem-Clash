import sys, os
from PIL import Image
from rembg import remove, new_session
S = new_session("isnet-general-use")
O = "/mnt/project-files/gem-clash/polish/gpt-menu/orig/"
OUT = "/tmp/cut/out/"; os.makedirs(OUT, exist_ok=True)
J = {
 "arena": {
  "portrait": (225,495,700,930), "logo": (295,160,650,315), "coin": (478,50,558,130), "gem": (718,48,800,132),
  "trophy": (82,390,205,500), "gift": (738,378,865,500), "fire": (265,900,350,995), "dumbbell": (75,1050,200,1135),
  "ask": (765,1050,840,1135), "go": (245,1020,695,1195), "tab_arena": (60,1535,205,1612), "tab_skills": (330,1530,405,1612),
  "tab_quests": (548,1535,630,1612), "tab_profile": (775,1535,865,1612), "check": (322,1262,398,1336)},
 "skills": {
  "t_skills": (190,135,825,290), "coin2": (533,18,617,96), "gem2": (780,14,870,100), "tab_trophy2": (95,1365,200,1450), "tab_clip2": (590,1360,685,1455)},
 "quests": {
  "t_quests": (175,125,850,290), "q_win": (40,490,200,600), "q_apple": (55,620,185,740), "q_bomb": (55,740,195,865),
  "q_bolt": (40,870,195,995), "q_swords": (50,1005,190,1120), "coins": (710,640,820,725), "gemr": (725,755,825,850),
  "calendar": (135,390,220,470), "chest": (55,1145,315,1335), "done": (710,1020,805,1100), "pile": (795,1175,975,1305), "coins1": (675,495,770,560)},
 "profile": {
  "t_profile": (225,115,800,245), "s_swords": (90,670,190,760), "s_trophy": (380,670,480,760), "s_fire": (690,665,785,765),
  "s_crown": (80,795,190,890), "s_star": (380,795,480,895), "s_troph2": (675,800,805,895), "league": (352,460,450,560),
  "m1": (75,1005,295,1150), "m2": (315,1010,500,1170), "m3": (520,1015,715,1170), "pencil": (630,268,690,325), "bars": (318,585,388,645), "ribbon": (360,950,440,1025)},
 "road": {
  "t_road": (130,5,740,120), "r_chest": (95,258,260,375), "r_frame": (50,500,200,650), "r_gift": (675,640,810,760), "r_gems": (560,858,715,980),
  "r_ice": (70,1010,220,1130), "r_coins": (600,1145,745,1265), "r_medal": (612,140,760,250), "r_lock": (886,138,924,182), "r_hole": (668,390,815,505),
  "f_trophy": (25,1365,175,1485), "f_gift": (830,1360,980,1500), "r_cup": (558,625,640,690), "back": (15,20,120,105)},
 "match": {"sk_bolt": (40,445,120,540), "sk_fire": (645,445,725,540), "p_mix": (95,1540,175,1610), "p_pin": (300,1535,420,1605), "badge": (410,275,530,350)},
}
for src, items in J.items():
    im = Image.open(O+src+".png").convert("RGB")
    for name, box in items.items():
        c = im.crop(box); c.save(OUT+name+"_raw.png")
        big = c.resize((c.width*3, c.height*3), Image.LANCZOS)
        r = remove(big, session=S).resize((c.width*2, c.height*2), Image.LANCZOS)
        r.save(OUT+name+".png")
print("ok")
