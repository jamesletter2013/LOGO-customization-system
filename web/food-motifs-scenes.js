/**
 * Ninety-four named food subjects in eight serving scenes. These are authored
 * outlines, not rotated/resized copies: each scene changes the vessel, utensils,
 * portion arrangement and side dishes. Existing marks live in the older modules.
 */
export function createFoodSceneMotifs(h){
  const {polygon,ellipse,ellipseOutline,line,solid,transform,bowl,steam,chopsticks,noodleStrands,leaf,chili,dumpling,bun}=h;
  const box=(x,y,w,height,r=9,stroke=5.5)=>line([[x+r,y],[x+w-r,y],[x+w,y,x+w,y,x+w,y+r],[x+w,y+height-r],[x+w,y+height,x+w,y+height,x+w-r,y+height],[x+r,y+height],[x,y+height,x,y+height,x,y+height-r],[x,y+r],[x,y,x,y,x+r,y]],stroke);
  const outline=(outer,inner)=>[outer[0],inner[0].slice().reverse()];
  const place=(parts,x,y,scale=1,angle=0)=>transform(parts,{x,y,scale,angle});
  const grain=(x,y,a=0)=>place([ellipse(0,0,3,6)],x,y,1,a);
  const spiral=(x,y,rx,ry,turns=1.45,w=4)=>{const p=[];for(let i=0;i<=64;i++){const t=i/64,a=t*Math.PI*2*turns,r=1-.8*t;p.push([x+Math.cos(a)*rx*r,y+Math.sin(a)*ry*r]);}return line(p,w);};
  // Ingredients are drawn about (0,0), approximately 60 units wide. Negative
  // spaces remain actual holes, so the cutter gets the same silhouette as SVG.
  const ingredients={
    beef:()=>[outline(solid([-29,9],[-38,-8,-18,-27,3,-22],[29,-24,39,-4,29,14],[11,32,-14,27,-29,9]),solid([-20,7],[-27,-6,-13,-18,3,-14],[22,-16,28,-3,21,9],[9,22,-9,19,-20,7])),line([[-13,-6],[0,-2,8,2,15,9]],4.5)],
    pork:()=>[line([[-28,-17],[5,-29],[29,-13],[29,21],[-5,33],[-28,17],[-28,-17],[-5,-1],[29,-13]],5),line([[-5,-1],[-5,33]],4.5),line([[-26,-3],[-6,12],[27,0]],4.5),line([[-26,9],[-6,24],[27,12]],4.5)],
    chicken:()=>[line([[-19,22],[-39,10,-30,-20,-9,-23],[13,-37,40,-12,25,9],[15,26,-2,30,-19,22]],5),line([[-18,21],[-32,37]],9),ellipse(-35,40,7,5),line([[1,-15],[16,-20,25,-9,21,-1]],4.5)],
    wing:()=>[line([[-36,21],[-31,-5,-12,-18,5,-17],[19,-34,34,-24,32,-10],[29,4,13,19,0,24],[-13,33,-23,27,-36,21]],5.5),line([[-22,12],[-4,-3,10,-3,20,-11]],4.5),line([[-13,21],[3,7,13,6,24,-2]],4.5)],
    ribs:()=>[box(-28,-17,56,34,9),line([[-39,-8],[-28,-8]],7),line([[28,8],[39,8]],7),ellipse(-42,-8,6),ellipse(42,8,6),line([[-11,-11],[8,12]],4.5)],
    egg:()=>[line([[-31,7],[-41,-12,-18,-25,-7,-18],[9,-34,33,-19,28,-5],[43,14,20,32,4,24],[-15,35,-38,25,-31,7]],5),ellipseOutline(0,1,13,14,4.5)],
    mushroom:()=>[line([[-34,3],[-34,-36,34,-36,34,3],[-34,3]],5.5),line([[-10,4],[-13,28],[13,28],[10,4]],5),ellipse(-16,-7,4),ellipse(6,-16,4),ellipse(22,-5,3.5)],
    enoki:()=>[-22,-11,0,11,22].flatMap((x,i)=>[line([[x,30],[x*.8,-15-(i%2)*8]],4),ellipseOutline(x*.8,-19-(i%2)*8,9,7,3.5)]),
    shrimp:()=>[line([[-24,8],[-30,-12,-8,-32,14,-23],[37,-12,29,14,9,21],[-6,26,-18,12,-9,3]],5),line([[-20,-6],[-8,2]],4),line([[-7,-19],[0,-5]],4),line([[10,-21],[10,-6]],4),line([[24,-9],[15,1]],4),polygon([[7,21],[8,37],[20,29],[32,31],[24,15]]),line([[-24,7],[-43,-8,-46,3,-45,10]],4),ellipse(-18,3,3.5)],
    fish:()=>[line([[-31,0],[-13,-27,18,-26,36,0],[18,26,-13,27,-31,0]],5),polygon([[-30,0],[-47,-18],[-47,18]]),ellipse(23,-5,3.5),line([[12,-14],[4,0,7,10,15,14]],4),line([[-10,-19],[0,-31,10,-29,15,-20]],4)],
    crab:()=>[ellipseOutline(0,6,24,17,5),...[-1,1].flatMap(s=>[line([[s*22,1],[s*36,-5],[s*42,3]],4),line([[s*22,12],[s*35,19],[s*40,29]],4),line([[s*15,-7],[s*25,-23]],5),line([[s*25,-22],[s*39,-26,s*36,-42,s*28,-42],[s*31,-31,s*23,-30,s*19,-39],[s*13,-29,s*16,-24,s*25,-22]],4.5)]),ellipse(-8,-4,3.5),ellipse(8,-4,3.5)],
    squid:()=>[line([[-15,9],[-25,-15,-8,-42,0,-48],[8,-42,25,-15,15,9],[-15,9]],5),polygon([[-20,-22],[-35,-2],[-19,-8]]),polygon([[20,-22],[35,-2],[19,-8]]),...[-18,-9,0,9,18].map(x=>line([[x*.7,10],[x*.8,23,x*1.5,32,x*1.3,42]],4.5)),ellipse(-7,0,3),ellipse(7,0,3)],
    octopus:()=>[line([[-24,0],[-30,-22,-18,-38,0,-38],[18,-38,30,-22,24,0]],5),...[-1,1].flatMap(s=>[line([[s*22,1],[s*33,5,s*43,1,s*44,17],[s*45,30,s*32,35,s*30,24]],4.5),line([[s*13,8],[s*20,24,s*30,32,s*21,42]],4.5),line([[s*5,9],[s*10,28,s*10,42,s*6,47]],4.5)]),ellipse(-9,-10,3.5),ellipse(9,-10,3.5)],
    lobster:()=>[ellipseOutline(0,-2,12,24,4),line([[-10,19],[-13,34,13,34,10,19]],4),line([[-11,26],[11,26]],4),polygon([[0,35],[-13,45],[0,42],[13,45]]),...[-1,1].flatMap(s=>[line([[s*10,-14],[s*24,-28]],4.5),line([[s*24,-25],[s*37,-28,s*35,-44,s*28,-46],[s*27,-35,s*22,-37,s*20,-44],[s*12,-36,s*14,-28,s*24,-25]],4),line([[s*12,0],[s*25,1],[s*31,13]],4),line([[s*11,12],[s*25,17],[s*28,29]],4),line([[s*5,-24],[s*13,-43]],4)])],
    oyster:()=>[line([[-28,22],[-47,5,-30,-23,-14,-28],[2,-43,24,-32,28,-16],[47,5,28,32,8,34],[-7,43,-20,34,-28,22]],5),line([[-21,17],[-31,3,-17,-18,0,-19],[19,-27,32,4,18,19],[4,31,-10,28,-21,17]],4),ellipseOutline(0,7,12,10,4)],
    scallop:()=>[line([[-26,27],[-52,0,-37,-31,-17,-24],[-7,-43,7,-43,17,-24],[37,-31,52,0,26,27],[-26,27]],5),line([[-19,27],[-21,38],[21,38],[19,27]],4.5),line([[0,25],[0,-29]],4),line([[-12,23],[-21,-20]],4),line([[12,23],[21,-20]],4),line([[-23,17],[-35,-6]],4),line([[23,17],[35,-6]],4)],
    clam:()=>[line([[0,1],[-23,6,-41,-5,-36,-22],[-30,-42,-8,-25,0,-10],[8,-25,30,-42,36,-22],[41,-5,23,6,0,1]],5),line([[0,4],[-26,-5,-37,11,-24,27],[-12,40,0,20,0,20],[0,20,12,40,24,27],[37,11,26,-5,0,4]],5),line([[-8,-4],[-24,-22]],4),line([[8,-4],[24,-22]],4),ellipseOutline(0,4,12,7,3.5)],
    tofu:()=>[line([[-27,-15],[5,-28],[30,-13],[30,21],[-3,34],[-27,18],[-27,-15],[-3,0],[30,-13]],5),line([[-3,0],[-3,34]],4.5),ellipse(-14,5,3),ellipse(13,7,3),ellipse(16,-14,3)],
    greens:()=>[line([[0,34],[0,-10]],5),...leaf(-2,1,.95,-1.05),...leaf(0,7,.9,.2),...leaf(-1,21,.7,-1.2),...leaf(1,24,.65,.5)],
    cabbage:()=>[line([[-12,32],[-26,8,-33,-3,-24,-13],[-33,-33,-5,-39,0,-25],[12,-45,36,-22,22,-10],[38,4,18,22,12,32],[-12,32]],5),line([[0,26],[0,-17]],4.5),line([[-1,13],[-17,-7]],4),line([[1,5],[18,-15]],4),line([[-1,23],[-16,6]],4)],
    lotus:()=>[ellipseOutline(0,0,34,31,5),ellipseOutline(0,0,7,7,3.5),...Array.from({length:5},(_,i)=>{const a=i*Math.PI*2/5;return ellipseOutline(Math.cos(a)*20,Math.sin(a)*18,6,7,3.5);})],
    corn:()=>[line([[-19,27],[-30,0,-15,-32,0,-32],[15,-32,30,0,19,27]],5),...[-10,0,10].flatMap(x=>[-19,-5,9].map(y=>box(x-3,y,6,9,2,3))),line([[-1,34],[-29,28,-39,4,-35,-6],[-14,0,-1,16,-1,34],[1,34],[29,28,39,4,35,-6],[14,0,1,16,1,34]],5)],
    tomato:()=>[line([[-29,2],[-35,-19,-12,-30,0,-17],[12,-30,35,-19,29,2],[35,28,10,37,0,28],[-10,37,-35,28,-29,2]],5),line([[-17,-20],[0,-12],[17,-20]],4.5),line([[0,-13],[3,-33]],4.5),line([[-21,4],[-22,16,-15,22,-10,22]],4)],
    carrot:()=>[line([[-19,-17],[1,-30,22,-17,17,-6],[-1,20,-17,36,-24,40],[-24,24,-24,-2,-19,-17]],5),line([[1,-26],[-8,-45]],4.5),line([[6,-24],[11,-46]],4.5),line([[12,-21],[28,-33]],4.5),line([[-15,-4],[-4,2]],4),line([[-18,12],[-10,17]],4)],
    pumpkin:()=>[ellipseOutline(0,4,35,29,5),ellipseOutline(0,4,18,29,4),line([[0,-23],[0,33]],4),line([[-6,-25],[-5,-40,9,-40,10,-27]],5),line([[10,-28],[22,-38,34,-29,25,-21]],4.5)],
    bamboo:()=>[line([[0,-39],[-16,-14,-32,11,-29,28],[-19,43,19,43,29,28],[32,11,16,-14,0,-39]],5),line([[-15,-8],[0,2],[16,-8]],4.5),line([[-25,10],[0,20],[25,10]],4.5),line([[-28,27],[0,35],[28,27]],4.5)],
    chili:()=>chili(0,5,1.08,-.35),
    sausage:()=>[line([[-28,-13],[-23,-26,19,-22,28,-8],[43,8,28,28,10,23],[-9,18,-31,9,-28,-13]],5),polygon([[-27,-10],[-41,-19],[-40,-2]]),polygon([[26,15],[41,12],[36,29]]),line([[-15,-12],[-6,9]],4),line([[1,-9],[10,14]],4)],
    meatball:()=>[ellipseOutline(0,0,28,28,5),line([[-18,-7],[-6,-22,12,-20,20,-6]],4.5),ellipse(-7,10,3),ellipse(12,6,3)],
    onion:()=>[line([[-8,-25],[-38,-3,-37,17,-19,29],[0,41,31,31,34,11],[38,-6,17,-19,8,-25]],5),line([[-8,-24],[-4,-39],[4,-39],[8,-24]],4.5),line([[-2,-21],[-16,5,-16,22,-4,31]],4),line([[4,-21],[21,5,17,22,5,31]],4)],
    peanut:()=>[line([[-20,0],[-42,-29,-10,-49,5,-25],[35,-41,49,-5,23,7],[44,33,9,45,-2,24],[-28,42,-43,15,-20,0]],5),line([[-18,1],[-2,-13,7,-12,20,5]],4),line([[-15,-18],[-8,-26]],4),line([[11,22],[20,16]],4)],
    cucumber:()=>[line([[-30,-16],[8,-32,39,-7,28,16],[-3,42,-39,14,-30,-16]],5),ellipseOutline(1,1,21,18,4.5),...[-1,1].flatMap(s=>[ellipse(s*7,-5,3,4),ellipse(s*7,7,3,4)])],
    tripe:()=>[line([[-32,-17],[-17,-29,14,-31,33,-17],[23,0,30,19,13,34],[-7,22,-20,32,-33,16],[-26,2,-29,-7,-32,-17]],5),...[-17,-5,7,19].map(x=>line([[x,-15],[x-7,0,x+7,12,x,24]],4))],
    potato:()=>[line([[-30,-8],[-40,-29,-8,-36,9,-22],[31,-28,43,-2,24,16],[11,40,-17,35,-20,19],[-37,17,-39,4,-30,-8]],5),ellipse(-16,-6,3),ellipse(12,-10,3),ellipse(8,17,3)],
    kelp:()=>[line([[-27,-31],[-12,-38,4,-26,18,-34],[29,-22,11,-8,22,5],[34,19,17,40,5,32],[-11,42,-27,22,-17,11],[-8,-2,-31,-13,-27,-31]],5),line([[-10,-25],[4,-9,-11,6,5,28]],4)],
    wheat:()=>[line([[0,36],[0,-31]],4.5),...[-1,1].flatMap(s=>[0,1,2].map(i=>solid([0,20-i*17],[s*18,19-i*17,s*25,3-i*17,s*18,-3-i*17],[s*4,1-i*17,0,11-i*17,0,20-i*17]))),solid([0,-31],[-10,-37,-9,-48,0,-54],[9,-48,10,-37,0,-31])],
    soy:()=>[ellipseOutline(-14,-9,18,23,4.5),line([[-10,-27],[-22,-6,-2,6,-13,12]],4),ellipseOutline(18,13,17,22,4.5),line([[21,-4],[9,15,29,27,18,32]],4)],
    sesame:()=>[ellipseOutline(0,0,31,26,5),...[-17,0,17].flatMap((x,i)=>[...grain(x,-8,i*.4-.5),...grain(x+3,10,.7-i*.3)])],
    beans:()=>[-1,1].flatMap(s=>place([line([[-13,-21],[-32,-11,-26,17,-7,23],[18,29,28,0,11,-9],[-6,-20,4,-25,-13,-21]],4.5),line([[-10,-9],[-15,9,2,17,10,11]],3.5)],s*17,s*8,.8,s*.4)),
    oats:()=>[line([[0,38],[0,-35]],4.5),...[-1,1].flatMap(s=>[0,1,2,3].flatMap(i=>place([ellipseOutline(0,0,7,13,3.5)],s*11,19-i*17,1,s*.65)))],
    date:()=>[ellipseOutline(-14,-5,16,29,4.5),line([[-15,-25],[-25,-1,-11,15,-16,21]],3.5),...place([ellipseOutline(0,0,16,26,4.5),line([[0,-19],[-9,-2,6,13,-2,20]],3.5)],18,11,1,.35)],
    taro:()=>[line([[-27,-11],[-25,-35,19,-40,31,-15],[44,10,19,34,-3,32],[-31,35,-41,9,-27,-11]],5),line([[-23,-5],[22,-20]],4),line([[-25,9],[30,-6]],4),line([[-15,24],[25,12]],4)],
    strawberry:()=>[line([[-28,-8],[-36,10,-11,37,0,42],[11,37,36,10,28,-8],[17,-26,-17,-26,-28,-8]],5),polygon([[-25,-19],[-9,-18],[0,-32],[9,-18],[25,-19],[11,-6],[0,-13],[-11,-6]]),...[-13,12].flatMap(x=>[ellipse(x,4,2.5,4),ellipse(x*.65,20,2.5,4)])],
    lemon:()=>[line([[-31,-7],[-34,-18,-19,-30,-8,-27],[10,-37,34,-16,31,3],[41,15,23,29,12,27],[-9,38,-34,13,-31,-7]],5),line([[-20,-9],[-17,-18,-8,-22,-2,-20]],4)],
    peach:()=>[line([[0,-19],[-23,-34,-39,-11,-30,11],[-24,32,-4,40,0,36],[4,40,24,32,30,11],[39,-11,23,-34,0,-19]],5),line([[0,-18],[-9,0,-1,18,0,35]],4.5),...leaf(1,-19,.65,-.3)],
    orange:()=>[ellipseOutline(0,0,33,33,5),ellipseOutline(0,0,24,24,3.5),...Array.from({length:6},(_,i)=>{const a=i*Math.PI/3;return line([[0,0],[Math.cos(a)*23,Math.sin(a)*23]],3.5);})],
    mango:()=>[line([[-22,26],[-43,4,-20,-29,7,-32],[40,-38,43,0,23,20],[7,37,-10,41,-22,26]],5),line([[-14,21],[-21,5,-3,-15,15,-17]],4.5)],
    coconut:()=>[line([[-33,-2],[-26,37,24,37,33,-2]],5),ellipseOutline(0,-2,34,15,5),ellipseOutline(0,-2,24,8,3.5),line([[7,-5],[19,-39],[33,-39]],4.5),line([[-20,10],[-16,21]],4),line([[0,13],[0,26]],4),line([[20,10],[16,21]],4)],
    coffee:()=>[ellipseOutline(0,0,24,35,5),line([[3,-27],[-17,-6,17,8,-3,28]],5)],
    tea:()=>[line([[0,35],[0,-15]],4.5),...leaf(-1,8,1,-1.15),...leaf(1,-5,1,.2),...leaf(0,-16,.7,-.45)],
    milk:()=>[line([[-15,-20],[-15,-6],[-26,5],[-26,35],[26,35],[26,5],[15,-6],[15,-20]],5),box(-17,-32,34,12,3,4.5),line([[-24,9],[24,9]],4),line([[0,15],[-11,26,0,34,0,31],[11,34,11,26,0,15]],3.5)],
    cheese:()=>[line([[-31,6],[10,-25],[34,-9],[34,23],[-31,36],[-31,6],[34,-9]],5),ellipseOutline(10,9,6,6,3.5),ellipseOutline(-13,20,5,5,3.5),line([[6,-16],[18,-10]],4)],
    toast:()=>[line([[-27,-8],[-42,-25,-21,-39,-9,-30],[9,-38,41,-28,27,-8],[27,33],[-27,33],[-27,-8]],5),box(-18,-10,36,34,5,4),line([[-12,-24],[13,-22]],3.5)],
  };
  const subjects=[
    ['noodles','beef-broth','清炖牛肉面','beef','greens',['牛肉面','拉面','清汤']],
    ['noodles','rib-broth','排骨鲜汤面','ribs','onion',['排骨面','汤面']],
    ['noodles','tomato-egg','番茄鸡蛋面','tomato','egg',['番茄面','鸡蛋面']],
    ['noodles','scallion-oil','葱油拌面','greens','onion',['葱油面','干拌面']],
    ['noodles','mushroom-chicken','香菇鸡丝面','mushroom','chicken',['鸡丝面','菌菇面']],
    ['noodles','braised-pork','卤肉香拌面','pork','chili',['卤肉面','拌面']],
    ['noodles','shrimp-wonton','鲜虾云吞面','shrimp','fish',['云吞面','虾仁面']],
    ['noodles','sesame-paste','麻酱凉拌面','sesame','cucumber',['麻酱面','凉面']],
    ['dumplings','pork-cabbage','白菜猪肉饺','cabbage','pork',['白菜饺','猪肉饺']],
    ['dumplings','leek-egg','韭菜鸡蛋饺','greens','egg',['韭菜饺','素饺']],
    ['dumplings','shrimp-chive','鲜虾三鲜饺','shrimp','greens',['虾饺','三鲜饺']],
    ['dumplings','mushroom-tofu','香菇素鲜饺','mushroom','tofu',['菌菇饺','素食']],
    ['dumplings','corn-pork','玉米鲜肉饺','corn','pork',['玉米饺','鲜肉饺']],
    ['dumplings','beef-onion','洋葱牛肉饺','beef','onion',['牛肉饺','水饺']],
    ['dumplings','lamb-carrot','胡萝卜羊肉饺','carrot','beef',['羊肉饺','胡萝卜饺']],
    ['dumplings','fish-celery','鱼肉芹香饺','fish','greens',['鱼肉饺','鲅鱼饺']],
    ['rice-noodles','snail-bamboo','酸笋螺蛳粉','bamboo','chili',['螺蛳粉','柳州']],
    ['rice-noodles','bridge-chicken','鸡汤过桥米线','chicken','mushroom',['过桥米线','鸡汤米线']],
    ['rice-noodles','beef-stock','牛腩鲜汤米粉','beef','tomato',['牛腩粉','米粉']],
    ['rice-noodles','sour-hot','酸辣红薯粉','chili','peanut',['酸辣粉','红薯粉']],
    ['rice-noodles','shrimp-roll','鲜虾滑肠粉','shrimp','egg',['肠粉','虾仁肠粉']],
    ['rice-noodles','guilin-gravy','卤香桂林米粉','pork','soy',['桂林米粉','卤粉']],
    ['rice-noodles','fish-vermicelli','鲜鱼细粉丝','fish','greens',['鱼粉','鱼汤粉']],
    ['malatang','lotus-slice','脆藕鲜煮','lotus','chili',['藕片','麻辣烫']],
    ['malatang','tofu-puff','豆香麻辣煮','tofu','soy',['豆腐','豆泡']],
    ['malatang','fish-ball','弹牙鱼丸烫','meatball','fish',['鱼丸','丸子']],
    ['malatang','enoki-bunch','金针菇鲜烫','enoki','greens',['金针菇','菌菇']],
    ['malatang','potato-slice','土豆片热辣烫','potato','chili',['土豆片','洋芋']],
    ['malatang','kelp-ribbon','海带鲜香煮','kelp','tofu',['海带','麻辣烫']],
    ['malatang','sausage-corn','香肠玉米烫','sausage','corn',['香肠','玉米']],
    ['malatang','garden-mix','田园蔬菜烫','carrot','cabbage',['蔬菜','素烫']],
    ['hotpot','wild-mushroom','山珍菌汤锅','mushroom','enoki',['菌汤锅','蘑菇']],
    ['hotpot','tomato-broth','鲜红番茄锅','tomato','onion',['番茄锅','汤底']],
    ['hotpot','crispy-tripe','脆嫩毛肚锅','tripe','chili',['毛肚','牛肚']],
    ['hotpot','beef-roll','鲜切肥牛锅','beef','greens',['肥牛','牛肉火锅']],
    ['hotpot','ocean-mix','鲜虾海味锅','shrimp','scallop',['海鲜锅','海味']],
    ['hotpot','lamb-shabu','清汤涮羊肉','ribs','onion',['涮羊肉','羊肉火锅']],
    ['hotpot','pepper-chicken','青椒鸡香锅','chili','chicken',['鸡火锅','青椒锅']],
    ['hotpot','coconut-chicken','椰香鸡汤锅','coconut','chicken',['椰子鸡','鸡汤锅']],
    ['buns','pork-juice','鲜肉灌汤包','pork','onion',['肉包','灌汤包']],
    ['buns','cabbage-veg','白菜素菜包','cabbage','greens',['菜包','素包']],
    ['buns','shiitake-greens','香菇青菜包','mushroom','greens',['香菇包','青菜包']],
    ['buns','milk-custard','浓香奶黄包','milk','egg',['奶黄包','流沙包']],
    ['buns','sweet-red-bean','绵甜豆沙包','beans','soy',['豆沙包','红豆包']],
    ['buns','black-sesame','芝麻香甜包','sesame','wheat',['芝麻包','甜包']],
    ['buns','barbecue-pork','蜜汁叉烧包','pork','sesame',['叉烧包','广式包点']],
    ['buns','golden-pumpkin','金色南瓜包','pumpkin','wheat',['南瓜包','杂粮包']],
    ['barbecue','cumin-lamb','孜然羊肉串','beef','onion',['羊肉串','孜然']],
    ['barbecue','honey-wing','蜜汁烤鸡翅','wing','sesame',['鸡翅','烤翅']],
    ['barbecue','pork-ribs','炭香烤排骨','ribs','chili',['烤排骨','肉串']],
    ['barbecue','sea-prawn','盐烤大虾串','shrimp','lemon',['烤虾','海鲜烧烤']],
    ['barbecue','iron-squid','铁板鲜鱿串','squid','chili',['烤鱿鱼','铁板']],
    ['barbecue','garlic-oyster','蒜香烤生蚝','oyster','onion',['烤生蚝','蒜蓉']],
    ['barbecue','sweet-corn','香甜烤玉米','corn','sesame',['烤玉米','素烧烤']],
    ['barbecue','crisp-sausage','脆皮烤肠串','sausage','chili',['烤肠','香肠']],
    ['restaurant','chef-fresh','主厨鲜食','wing','mushroom',['主厨','私房菜']],
    ['restaurant','grain-rice','五谷好饭','wheat','corn',['米饭','五谷','快餐']],
    ['restaurant','garden-table','田园好食','carrot','greens',['轻食','蔬菜','餐厅']],
    ['restaurant','soup-spoon','鲜汤小馆','tofu','mushroom',['汤馆','鲜汤']],
    ['restaurant','sea-kitchen','海味厨房','fish','shrimp',['海鲜','餐厅']],
    ['restaurant','meat-feast','肉香食堂','pork','ribs',['肉食','食堂']],
    ['restaurant','plant-kitchen','素味厨房','lotus','cabbage',['素食','餐馆']],
    ['seafood','river-fish','江鲜整鱼','fish','greens',['鲜鱼','鱼馆']],
    ['seafood','sweet-prawn','鲜甜海虾','shrimp','lemon',['海虾','虾馆']],
    ['seafood','hairy-crab','膏香鲜蟹','crab','onion',['大闸蟹','蟹馆']],
    ['seafood','fresh-squid','鲜嫩鱿鱼','squid','chili',['鱿鱼','海鲜']],
    ['seafood','pearl-oyster','肥美生蚝','oyster','lemon',['生蚝','牡蛎']],
    ['seafood','garlic-scallop','蒜香扇贝','scallop','greens',['扇贝','贝类']],
    ['seafood','baby-octopus','鲜香八爪鱼','octopus','chili',['章鱼','八爪鱼']],
    ['seafood','rock-lobster','招牌鲜龙虾','lobster','lemon',['龙虾','海味']],
    ['seafood','white-clam','白灼鲜花蛤','clam','onion',['花蛤','蛤蜊']],
    ['breakfast','oat-congee','燕麦养生粥','oats','wheat',['燕麦粥','养生粥']],
    ['breakfast','pumpkin-congee','南瓜小米粥','pumpkin','corn',['南瓜粥','小米粥']],
    ['breakfast','date-congee','红枣暖心粥','date','beans',['红枣粥','八宝粥']],
    ['breakfast','soy-morning','浓豆香早点','soy','sesame',['豆浆','早点']],
    ['breakfast','egg-toast','煎蛋麦香早餐','toast','egg',['吐司','煎蛋']],
    ['breakfast','sesame-pancake','芝麻麦香饼','sesame','wheat',['烧饼','芝麻饼']],
    ['breakfast','potato-sandwich','土豆轻食早餐','potato','cheese',['三明治','轻食']],
    ['breakfast','purple-rice','紫米杂粮早餐','taro','beans',['紫米','杂粮饭团']],
    ['homestyle','sweet-ribs','糖醋排骨小炒','ribs','tomato',['糖醋排骨','家常菜']],
    ['homestyle','red-pork','浓香红烧肉','pork','onion',['红烧肉','卤肉']],
    ['homestyle','tomato-eggs','番茄炒鸡蛋','tomato','egg',['番茄炒蛋','家常小炒']],
    ['homestyle','seasonal-greens','清炒时蔬','greens','carrot',['时蔬','素菜']],
    ['homestyle','spicy-tofu','麻婆豆腐小炒','tofu','chili',['麻婆豆腐','川菜']],
    ['homestyle','mushroom-chicken','香菇滑鸡小炒','chicken','mushroom',['香菇滑鸡','鸡肉']],
    ['homestyle','ginger-fish','葱香鲜鱼家味','fish','greens',['清蒸鱼','葱姜鱼']],
    ['drinks','roast-coffee','醇香焙煎咖啡','coffee','milk',['咖啡','拿铁','美式']],
    ['drinks','fresh-lemon','手打清香柠檬茶','lemon','tea',['柠檬茶','果茶']],
    ['drinks','milk-tea','鲜奶醇香茶','milk','tea',['奶茶','鲜奶茶']],
    ['drinks','berry-milk','鲜莓牛乳茶','strawberry','milk',['草莓','莓果奶茶']],
    ['drinks','peach-tea','蜜桃清香茶','peach','tea',['蜜桃茶','桃子']],
    ['drinks','coconut-latte','生椰醇香拿铁','coconut','coffee',['生椰拿铁','椰子']],
    ['drinks','matcha-milk','清香抹茶牛乳','tea','milk',['抹茶','牛乳']],
    ['drinks','orange-tea','鲜橙果粒茶','orange','tea',['橙茶','鲜橙汁']],
  ];
  const sceneNames=['招牌鲜食','双份分享','热锅现做','筷勺好味','随行打包','备料手作','拱门店标','一餐搭配'];
  const drinkSceneNames=['鲜饮高杯','醇香热杯','分享茶壶','冰饮手作','随行纸杯','大肚冷萃','复古饮罐','茶点搭配'];
  function ingredient(key,x,y,scale=1,angle=0){return place(ingredients[key](),x,y,scale,angle);}
  function food(subject,x,y,scale=1,style=0){
    const [category,, ,primary,secondary]=subject;let parts=[];
    if(category==='noodles'||category==='rice-noodles'){
      if(style%2===0)parts=[...noodleStrands(-37,3,6,35,14),line([[-48,37],[-20,48,25,46,49,34]],4)];
      else parts=[spiral(0,20,48,21,1.8,4.3),...chopsticks(4,-44,-.25,55)];
      parts.push(...ingredient(primary,-13,-25,.73),...ingredient(secondary,36,-8,.46));
    }else if(category==='dumplings'){
      if(style%2===0)parts=[...dumpling(0,14,.66),...ingredient(primary,-31,-42,.45),...ingredient(secondary,26,-42,.4)];
      else parts=[...dumpling(-28,22,.42,-.18),...dumpling(27,17,.44,.16),...ingredient(primary,0,-32,.59),...ingredient(secondary,43,-29,.35)];
    }else if(category==='buns'){
      parts=style%2===0?[...bun(0,16,.76)]:[...bun(-28,22,.47),...bun(28,15,.49)];
      parts.push(...ingredient(primary,-23,-39,.48),...ingredient(secondary,24,-34,.39));
    }else if(category==='barbecue'){
      parts=[line([[-26,-38],[-26,53]],4.2),line([[26,-38],[26,53]],4.2),...ingredient(primary,-26,-9,.77),...ingredient(primary,26,20,.66),...ingredient(secondary,28,-40,.39)];
    }else if(category==='breakfast'){
      parts=[...ingredient(primary,-13,-8,1.06),...ingredient(secondary,34,23,.6),...grain(-40,33,-.3),...grain(-28,41,.7),...grain(11,44,-.4)];
    }else{
      parts=[...ingredient(primary,-13,-8,category==='seafood'?1.16:1.02),...ingredient(secondary,38,24,.55),line([[-42,42],[-13,50,20,50,44,42]],4.5)];
    }
    return place(parts,x,y,scale);
  }
  function smallSauce(x,y){return [ellipseOutline(x,y,22,9,4.5),line([[x-21,y],[x-18,y+20,x+18,y+20,x+21,y]],4.5),ellipse(x-5,y,3),ellipse(x+6,y+1,3)];}
  function sideCup(x,y){return [line([[x-17,y],[x-14,y+46],[x+14,y+46],[x+17,y]],5),line([[x-20,y],[x+20,y]],4.5),line([[x+4,y],[x+14,y-26]],4.5),line([[x-11,y+20],[x+11,y+20]],3.5)];}
  function flame(x=128,y=225){return [line([[x-24,y],[x-18,y-15,x-6,y-9,x-7,y-25],[x+8,y-15,x+5,y-4,x+13,y-17],[x+27,y-7,x+24,y+2,x+15,y+6],[x+1,y+14,x-15,y+11,x-24,y]],4.5)];}
  const categorySceneNames={
    noodles:['热汤碗香','盘中面涡','砂锅慢煮','筷挑面瀑','竹盒面香','手擀麦香','麦穗面徽','一碗一饮'],
    'rice-noodles':['鲜汤粉碗','爽滑盘粉','砂锅米线','筷挑粉瀑','竹盒鲜粉','手作粉卷','稻香粉徽','粉饮搭配'],
    dumplings:['月牙蒸纸','花开满盘','竹笼鲜蒸','筷夹鲜饺','揭笼见鲜','擀皮手作','笑脸饺厨','一饺一茶'],
    buns:['蒸纸鲜包','花团包点','竹笼晨香','托手送包','揭笼包香','面杖手作','笑脸包厨','包茶早点'],
    malatang:['双耳鲜烫','满盘鲜涮','铜炉热烫','汤勺鲜烫','小炉慢烫','鲜蔬围炉','热辣椒锅','蘸香鲜烫'],
    hotpot:['双耳沸锅','鸳鸯涮鲜','铜炉涮香','一勺锅香','小炉慢煮','鲜食围炉','热辣椒锅','锅边蘸香'],
    barbecue:['炭火双串','扇签飘香','烤网上新','夹起好味','街角烤车','木板炭香','烈焰烤徽','烤串蘸香'],
    restaurant:['主厨上菜','团圆拼盘','双耳小炒','一勺好食','便当好食','厨房手作','微笑厨师','一餐一饮'],
    seafood:['海浪鲜味','群鲜游海','双耳海鲜锅','一钩鲜味','扬帆海味','渔网鲜收','海滴鲜徽','柠香海味盘'],
    breakfast:['朝阳暖碗','早安餐盘','小锅晨煮','一勺早安','早安纸袋','麦香晨食','暖心早餐','一餐早安'],
    homestyle:['锅气小炒','家味拼盘','双耳家常煲','一勺家味','家常便当','砧板现做','暖心厨帽','一菜一汤'],
  };
  function rimBowl(x,y,w=176,depth=48){return [...bowl(x,y,w,depth),ellipseOutline(x,y,w/2,15,4.5)];}
  function deepPot(x=128,y=145,w=164,depth=67){const l=x-w/2,r=x+w/2;return [line([[l,y],[l+3,y+depth-9,x-38,y+depth,x,y+depth],[x+38,y+depth,r-3,y+depth-9,r,y]],6),ellipseOutline(x,y,w/2,18,5),line([[l-1,y+12],[l-26,y+8,l-28,y+36,l+6,y+35]],6),line([[r+1,y+12],[r+26,y+8,r+28,y+36,r-6,y+35]],6),line([[x-32,y+depth+10],[x+32,y+depth+10]],5)];}
  function steamer(y=165){return [ellipseOutline(128,y,100,28,5.5),line([[28,y],[28,y+43,228,y+43,228,y]],5.5),...[-73,-49,-25,0,25,49,73].map(dx=>line([[128+dx,y+19],[128+dx,y+37]],4))];}
  function rollingPin(x,y,angle=-.12){return place([box(-62,-10,124,20,7,5),line([[-83,0],[-65,0]],8),line([[65,0],[83,0]],8)],x,y,1,angle);}
  function chefHat(x,y,scale=1){return place([line([[-44,13],[-73,-4,-57,-39,-32,-26],[-22,-59,22,-59,32,-26],[57,-39,73,-4,44,13]],5.5),line([[-44,9],[-44,39],[44,39],[44,9]],5.5),line([[-43,25],[43,25]],4)],x,y,scale);}
  function heart(x,y,scale=1){return place([line([[0,42],[-18,30,-58,0,-43,-25],[-31,-47,-6,-36,0,-18],[6,-36,31,-47,43,-25],[58,0,18,30,0,42]],5.5)],x,y,scale);}
  function grainStalk(x,y,angle=0){return ingredient('wheat',x,y,.75,angle);}
  function categoryScene(subject,mode){
    const category=subject[0],primary=subject[3],secondary=subject[4];
    const main=(x,y,s=1,style=mode)=>food(subject,x,y,s,style);
    const symbol=(x,y,s=1)=>ingredient(primary,x,y,s);
    const garnish=(x,y,s=.5)=>ingredient(secondary,x,y,s);
    const smallMeal=(x,y,s=1)=>place([...main(0,-21,.72),...rimBowl(0,16,126,30)],x,y,s);
    if(category==='noodles'||category==='rice-noodles'){
      switch(mode){
        case 0:return [...rimBowl(128,161,182,53),...main(128,113,1.08,0),steam(77,74,34),steam(182,71,34)];
        case 1:return [ellipseOutline(128,158,107,65,5.5),spiral(128,162,76,39,2.1,5),...symbol(88,132,.75),...garnish(172,151,.65),...chopsticks(131,62,-.2,104)];
        case 2:return [...deepPot(128,155,169,57),...main(128,107,1,0),steam(75,78,31),steam(179,74,36)];
        case 3:return [...chopsticks(78,48,-.1,137),...noodleStrands(95,59,6,90,12),...rimBowl(128,169,180,47),...symbol(70,148,.57),...garnish(183,145,.6)];
        case 4:return [box(38,87,180,129,12,6),line([[48,101],[208,101]],4),line([[48,201],[208,201]],4),...main(128,144,1.05,1),...chopsticks(78,55,-.13,139),...garnish(52,82,.47)];
        case 5:return [...rollingPin(128,58),...noodleStrands(75,104,8,91,15),...symbol(77,181,.75),...garnish(193,147,.65),line([[45,224],[212,224]],5.5)];
        case 6:return [...grainStalk(48,149,-.35),...grainStalk(208,149,.35),...smallMeal(128,153,1.02),...symbol(128,66,.8),line([[76,231],[180,231]],5)];
        default:return [...main(89,117,.9,0),...rimBowl(91,159,137,43),...sideCup(204,144),...smallSauce(159,211),line([[24,235],[231,235]],5)];
      }
    }
    if(category==='dumplings'||category==='buns'){
      const piece=(x,y,s=1,a=0)=>category==='buns'?place(bun(0,0,.88),x,y,s,a):dumpling(x,y,s*.77,a);
      switch(mode){
        case 0:return [line([[42,192],[48,176],[61,187],[73,175],[87,188],[101,177],[115,190],[131,178],[147,190],[161,177],[177,189],[193,178],[211,192]],4.5),...piece(128,141,1.14),...symbol(66,63,.56),...garnish(187,68,.5),steam(126,66,33)];
        case 1:return [ellipseOutline(128,140,104,87,5.5),...piece(128,90,.51),...piece(69,134,.5,-.55),...piece(181,134,.5,.55),...piece(101,182,.48,.25),...piece(160,183,.48,-.25),...smallSauce(128,140),...symbol(44,54,.4),...garnish(211,54,.4)];
        case 2:return [...steamer(167),...piece(80,139,.6),...piece(179,139,.6),...piece(128,90,.55),steam(84,78,34),steam(174,78,34),...symbol(128,217,.38),...garnish(199,219,.4)];
        case 3:return category==='dumplings'?[...piece(119,115,1.05,-.18),...chopsticks(137,60,-.27,94),...smallSauce(128,209),...symbol(61,184,.55),...garnish(202,164,.55)]:[...piece(128,106,1.07),line([[28,207],[77,181],[117,181],[139,165,160,167,165,179],[145,192],[178,192],[218,166],[228,174],[189,207],[161,221,135,220,111,211],[67,211],[35,231]],6),...symbol(58,66,.5),...garnish(201,61,.5)];
        case 4:return [...steamer(181),...piece(97,151,.68),...piece(167,150,.65),...place([ellipseOutline(0,0,90,27,5.5),...[-45,-22,0,22,45].map(dx=>line([[dx,-20],[dx,20]],3.8)),line([[-16,-28],[16,-28]],5)],131,59,1,-.3),...symbol(55,114,.47),...garnish(213,111,.44)];
        case 5:return [...rollingPin(128,56,.08),ellipseOutline(84,153,54,49,5),...piece(173,162,.69,.15),...symbol(91,149,.69),...garnish(193,97,.5),line([[43,223],[215,223]],5)];
        case 6:return [...chefHat(128,65,.64),...piece(128,154,1.02),ellipse(103,151,4),ellipse(151,151,4),line([[111,169],[128,184,134,181,145,169]],4.5),...symbol(43,192,.43),...garnish(210,193,.43),line([[101,224],[155,224]],5)];
        default:return [...piece(91,145,.9),...rimBowl(91,190,139,17),...sideCup(204,136),steam(202,111,33),...symbol(54,72,.48),...garnish(135,74,.43),line([[28,235],[230,235]],5)];
      }
    }
    if(category==='hotpot'||category==='malatang'){
      switch(mode){
        case 0:return [...deepPot(128,150,176,62),...main(128,112,1.03),steam(81,68,31),steam(177,67,34)];
        case 1:return [ellipseOutline(128,134,91,82,6),line([[128,56],[85,58,85,132,128,134],[172,136,172,211,128,213]],5.5),...symbol(91,113,.78),...garnish(162,166,.8),line([[35,115],[17,115],[17,155],[35,155]],5),line([[221,115],[239,115],[239,155],[221,155]],5)];
        case 2:return [ellipseOutline(128,157,92,37,6),line([[38,159],[46,208,210,208,218,159]],6),line([[106,148],[113,58],[143,58],[150,148]],6),ellipseOutline(128,58,16,6,4.5),...symbol(73,144,.63),...garnish(185,150,.61),steam(128,41,22),line([[96,224],[160,224]],6)];
        case 3:return [...deepPot(112,164,153,49),...main(101,124,.82),line([[153,126],[210,49]],10),ellipseOutline(180,87,20,28,5),...symbol(179,87,.4),...garnish(61,70,.65)];
        case 4:return [...deepPot(128,128,146,64),...main(128,91,.78),box(54,205,148,25,7,5.5),...flame(128,210),ellipse(179,218,4.5),steam(76,59,24),steam(176,57,25)];
        case 5:return [...deepPot(128,175,137,45),...main(128,133,.82),ellipseOutline(61,70,36,25,5),...symbol(61,70,.62),ellipseOutline(155,55,36,25,5),...garnish(155,55,.66),...chopsticks(191,103,1.21,87)];
        case 6:return [line([[128,24],[178,61,234,101,209,176],[202,222,159,233,128,232],[95,233,51,222,47,176],[22,101,78,61,128,24]],5.5),...deepPot(128,161,130,43),...main(128,121,.8),...chili(129,66,.65,-.2)];
        default:return [...deepPot(100,150,135,54),...main(100,112,.8),...smallSauce(207,184),...garnish(201,99,.68),...chopsticks(57,59,-.14,138),line([[35,235],[232,235]],5)];
      }
    }
    if(category==='barbecue'){
      switch(mode){
        case 0:return [...main(128,120,1.36),...flame(87,221),...flame(167,221),line([[58,242],[198,242]],5)];
        case 1:return [...place(main(0,0,.91),94,132,1,-.39),...place(main(0,0,.91),165,128,1,.36),...flame(128,222),...garnish(126,44,.5)];
        case 2:return [ellipseOutline(128,156,101,44,6),...[-52,-26,0,26,52].map(dx=>line([[63+dx*.45,127+Math.abs(dx)*.3],[173+dx*.45,183-Math.abs(dx)*.3]],4)),...symbol(96,143,1.04),...symbol(166,161,.84),line([[57,188],[45,228]],6),line([[199,188],[211,228]],6),...flame(128,221)];
        case 3:return [line([[52,214],[97,138],[184,48]],8),line([[76,230],[119,151],[201,67]],8),line([[184,48],[210,42],[215,55],[201,67]],5),...symbol(132,111,1.36),...garnish(194,191,.66),...flame(64,61)];
        case 4:return [box(25,95,155,119,10,6),line([[180,137],[211,137],[233,166],[233,214],[180,214]],6),box(190,149,24,32,4,4.5),ellipseOutline(64,219,18,18,5),ellipseOutline(199,219,18,18,5),line([[32,121],[171,121]],5),...symbol(82,165,.97),...garnish(143,178,.59),line([[39,85],[175,85]],5),...flame(124,60)];
        case 5:return [box(29,74,198,148,13,6),box(91,35,74,39,12,5),ellipse(128,53,6),...main(126,147,1.16),line([[48,204],[207,204]],4),...flame(52,102)];
        case 6:return [line([[127,24],[154,60,174,67,170,96],[192,78,210,112,211,139],[233,197,189,230,131,233],[65,236,26,195,44,143],[56,118,76,120,74,94],[95,112,103,111,104,77],[111,62,131,49,127,24]],5.5),...symbol(124,151,1.6),...garnish(147,204,.5)];
        default:return [...main(94,123,1.25),...smallSauce(202,184),...garnish(189,90,.7),line([[39,224],[216,224]],6),...flame(128,222)];
      }
    }
    if(category==='seafood'){
      const wave=(y,w=5)=>line([[27,y],[47,y-15,67,y+15,87,y],[107,y-15,127,y+15,147,y],[167,y-15,187,y+15,207,y],[219,y-7,226,y-8,233,y-2]],w);
      switch(mode){
        case 0:return [...symbol(129,121,1.92),wave(204,6),wave(223,4),...garnish(191,62,.5),ellipseOutline(54,68,7,7,3.5)];
        case 1:return [...symbol(77,92,1.03),...symbol(174,150,1.01),wave(213,5),ellipseOutline(186,53,9,9,4),ellipseOutline(211,77,6,6,3.5),...garnish(51,173,.67)];
        case 2:return [...deepPot(128,157,175,59),...main(128,117,1.03),steam(74,77,34),steam(180,73,36)];
        case 3:return [line([[189,25],[189,63],[180,79,151,69,158,54]],5),line([[189,25],[216,25]],5),...symbol(114,151,1.89),wave(231,5),...garnish(49,53,.59)];
        case 4:return [line([[31,165],[64,214],[191,214],[225,165],[31,165]],6),line([[128,31],[128,163]],5.5),polygon([[120,40],[120,151],[44,151]]),line([[138,60],[209,151],[138,151],[138,60]],5),...symbol(126,179,.7),wave(234,4.5),...garnish(202,56,.46)];
        case 5:return [line([[49,48],[43,182,207,182,201,48]],5.5),...[-56,-28,0,28,56].map(dx=>line([[128+dx,58],[112+dx,209]],3.5)),...[-40,-10,20,50].map(dy=>line([[49,100+dy],[207,90+dy]],3.5)),...symbol(128,132,1.42),line([[42,41],[211,41]],6)];
        case 6:return [line([[128,24],[100,61,47,110,47,158],[47,252,209,252,209,158],[209,110,156,61,128,24]],5.5),...symbol(126,153,1.53),...garnish(128,74,.5),wave(211,4)];
        default:return [ellipseOutline(128,157,108,70,5.5),...symbol(114,145,1.62),...ingredient('lemon',198,89,.69),...garnish(60,192,.55),...chopsticks(63,47,-.11,143)];
      }
    }
    if(category==='breakfast'){
      switch(mode){
        case 0:return [ellipseOutline(128,79,42,42,5),...Array.from({length:7},(_,i)=>{const a=Math.PI+i*Math.PI/6;return line([[128+Math.cos(a)*53,79+Math.sin(a)*53],[128+Math.cos(a)*66,79+Math.sin(a)*66]],4.5);}),...rimBowl(128,168,177,47),...main(128,126,1.01)];
        case 1:return [ellipseOutline(128,163,108,64,5.5),...main(92,140,1.06),...sideCup(203,78),...garnish(165,202,.68),line([[48,75],[89,75]],5)];
        case 2:return [...deepPot(128,153,166,61),...main(128,111,.97),steam(80,74,31),steam(180,71,33)];
        case 3:return [ellipseOutline(92,170,58,40,6),line([[140,146],[212,58]],12),...main(92,133,.84),...garnish(193,177,.65),...grainStalk(55,76,-.6)];
        case 4:return [line([[53,90],[203,90],[210,221],[46,221],[53,90]],6),line([[59,90],[85,58],[171,58],[197,90]],5),line([[99,59],[99,40],[157,40],[157,59]],5),...symbol(123,155,1.05),...garnish(181,192,.55),line([[75,104],[181,104]],4)];
        case 5:return [...grainStalk(48,131,-.35),...grainStalk(208,131,.35),...main(128,113,1.05),...rimBowl(128,165,156,45),line([[85,229],[171,229]],5)];
        case 6:return [...heart(128,138,1.91),...main(128,134,.9),...rimBowl(128,179,135,27),...garnish(128,63,.52)];
        default:return [...main(86,119,.87),...rimBowl(88,160,132,40),...sideCup(204,139),steam(202,112,29),...garnish(161,210,.61),line([[27,236],[231,236]],5)];
      }
    }
    // Restaurant and homestyle marks use plates, woks, cloches and bento boxes;
    // they deliberately do not inherit the noodle shop's serving bowl.
    if(category==='restaurant'||category==='homestyle'){
      switch(mode){
        case 0:return [line([[43,158],[61,211,196,211,214,158]],7),line([[40,158],[217,158]],5.5),line([[47,172],[21,149]],9),line([[208,171],[235,139]],9),...main(128,119,1.1),...flame(128,233),steam(78,68,31),steam(183,65,35)];
        case 1:return [ellipseOutline(128,151,108,76,6),ellipseOutline(128,151,93,61,4),...symbol(98,137,1.36),...garnish(171,159,.98),...garnish(84,192,.49),...chopsticks(126,54,-.17,107)];
        case 2:return [...deepPot(128,154,173,61),...main(128,111,1.04),steam(75,74,31),steam(179,71,34)];
        case 3:return [ellipseOutline(92,164,62,42,6),line([[145,144],[215,55]],12),...main(91,125,.83),...garnish(187,195,.77),...symbol(58,61,.53)];
        case 4:return [box(30,64,196,163,12,6),line([[151,65],[151,226]],4.5),line([[153,146],[223,146]],4.5),...symbol(91,136,1.3),...garnish(188,106,.79),...ingredient('wheat',187,190,.5),line([[43,52],[215,52]],5)];
        case 5:return [box(28,75,200,148,13,6),box(93,38,70,37,11,5.5),ellipse(128,54,5),...symbol(101,142,1.19),...garnish(170,183,.78),line([[186,91],[186,147]],7),line([[177,92],[197,92],[197,132],[177,132],[177,92]],5)];
        case 6:return [...chefHat(128,83,1.2),...symbol(130,181,.99),...garnish(52,193,.54),...garnish(205,193,.54),line([[86,230],[170,230]],5)];
        default:return [...main(88,124,.91),ellipseOutline(90,160,71,42,5),...smallSauce(204,177),steam(203,143,33),...garnish(182,77,.69),line([[27,227],[232,227]],5)];
      }
    }
    return null;
  }

  function scene(subject,mode){
    return subject[0]==='drinks'?drinkScene(subject,mode):categoryScene(subject,mode);
  }
  function drinkScene(subject,mode){
    const symbol=(x,y,scale=1)=>ingredient(subject[3],x,y,scale);
    const secondary=(x,y,scale=1)=>ingredient(subject[4],x,y,scale);
    switch(mode){
      case 0:return [line([[70,85],[82,218],[174,218],[186,85]],6),ellipseOutline(128,85,59,14,5),line([[151,82],[166,34],[188,34]],6),line([[79,117],[178,117]],4.5),...symbol(122,160,.86),...secondary(188,73,.47),line([[91,230],[165,230]],5)];
      case 1:return [line([[52,100],[53,187,71,211,121,211],[171,211,189,187,190,100]],6),ellipseOutline(121,100,69,16,5.5),line([[192,118],[239,108,246,175,187,179]],7),...symbol(119,158,.9),steam(94,69,36),steam(149,68,40),line([[42,231],[207,231]],5)];
      case 2:return [line([[72,102],[44,138,58,208,128,211],[198,208,212,138,184,102],[72,102]],6),line([[84,94],[94,79,162,79,173,94]],5.5),ellipseOutline(128,67,13,8,4.5),line([[66,126],[28,103],[27,139],[62,173]],6),line([[198,123],[240,111,242,178,200,180]],6),...symbol(126,157,.98),...secondary(87,58,.47),line([[91,227],[165,227]],5)];
      case 3:return [box(60,78,136,144,13,6),line([[155,78],[178,32],[199,32]],6),line([[62,111],[194,111]],4.5),...symbol(116,161,.82),box(155,128,24,25,4,4),box(77,191,24,18,4,4),...secondary(59,72,.55),line([[87,233],[169,233]],5)];
      case 4:return [line([[71,87],[84,217],[172,217],[185,87]],6),box(59,66,138,23,5,5.5),line([[75,65],[84,46],[172,46],[182,65]],5.5),line([[80,122],[178,122]],4.5),line([[84,185],[173,185]],4.5),...symbol(127,154,.64),...secondary(202,202,.49),line([[93,230],[163,230]],5)];
      case 5:return [line([[83,79],[60,144,60,211,128,216],[196,211,196,144,173,79]],6),line([[79,79],[177,79]],5),line([[175,99],[232,91,235,183,191,184]],6),line([[76,127],[181,127]],4.5),line([[106,78],[96,37]],6),...symbol(123,171,.87),...secondary(171,59,.53),line([[87,230],[169,230]],5)];
      case 6:return [box(70,64,116,158,21,6),ellipseOutline(128,65,53,12,4.5),ellipseOutline(135,61,15,5,3.5),line([[73,91],[183,91]],4.5),line([[73,195],[183,195]],4.5),...symbol(126,144,.92),...secondary(53,202,.57),line([[93,234],[163,234]],5)];
      default:return [line([[35,111],[39,178,57,199,103,199],[149,199,167,178,171,111]],6),ellipseOutline(103,111,67,14,5),line([[173,125],[215,115,220,171,169,176]],6),...symbol(102,157,.7),steam(79,82,35),steam(130,81,37),ellipseOutline(192,220,37,17,4.5),...secondary(191,210,.48),line([[24,240],[234,240]],5)];
    }
  }
  return subjects.flatMap(subject=>{
    const [category,key,name,primary,secondary,keywords]=subject;
    return Array.from({length:8},(_,mode)=>({
      id:`scene-${category}-${key}-${mode+1}`,name:`${name}·${(category==='drinks'?drinkSceneNames:categorySceneNames[category]||sceneNames)[mode]}`,category,minContourArea:1.2,minContourSpan:.65,
      keywords:[...keywords,name,category==='drinks'?drinkSceneNames[mode]:(categorySceneNames[category]||sceneNames)[mode]],draw:()=>scene(subject,mode),
    }));
  });
}
