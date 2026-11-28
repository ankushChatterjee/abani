import sys, json, random, subprocess, numpy as np
from PIL import Image, ImageFilter
S=sys.argv[1]; stage=sys.argv[2]; K=2048/1200
random.seed(3)
M=Image.open(S+'/mask2048.png')
_d={}
def dil(r):
    r=int(r)|1
    if r not in _d: _d[r]=np.array(M.filter(ImageFilter.MaxFilter(max(3,r))))>40
    return _d[r]
def horizon(x):
    x=max(0,min(1200,x)); return 322+(318-322)*x/480 if x<480 else 318+(350-318)*(x-480)/720
def clip(pl, size, pr=0.8, seglen=150, grow=0.5):
    """photo-coord polyline -> canvas strokes split where the (dilated) fighter mask is hit"""
    m=dil(size*grow) if grow>0 else (np.array(M.filter(ImageFilter.MinFilter(9)))>200 if grow<0 else None)
    pts=[]
    for (x0,y0),(x1,y1) in zip(pl,pl[1:]):
        n=max(1,int(np.hypot(x1-x0,y1-y0)*K/4))
        for i in range(n+1): pts.append(((x0+(x1-x0)*i/n)*K,(y0+(y1-y0)*i/n)*K))
    runs=[];run=[]
    for cx,cy in pts:
        ix,iy=int(min(2047,max(0,cx))),int(min(1151,max(0,cy)))
        if m is not None and m[iy,ix]:
            if len(run)>=3: runs.append(run)
            run=[]
        else: run.append((cx,cy))
    if len(run)>=3: runs.append(run)
    out=[]
    step=max(3,int(seglen/4))
    for run in runs:
        i=0
        while i<len(run)-1:
            j=min(len(run)-1,i+step)
            out.append([[round(min(2046,max(1,a)),1),round(min(1150,max(1,b)),1),pr] for a,b in (run[i],run[(i+j)//2],run[j])])
            i=j-1 if j<len(run)-1 else j
    return out
def call(name,args):
    f=S+'/_call.json'; json.dump(args,open(f,'w'))
    r=subprocess.run(['node','scripts/mcp-client.mjs','call',name,'@'+f],capture_output=True,text=True)
    if r.returncode: print(r.stdout,r.stderr); sys.exit(1)
def paint(brush,color,size,strokes,**kw):
    for i in range(0,len(strokes),300):
        call('paint',dict(brush=brush,color=color,size=size,strokes=strokes[i:i+300],**kw)); kw.pop('note',None)
dry=lambda: call('dry_canvas',{})
j=lambda a: (random.random()-.5)*2*a

if stage=='cover':
    dry()
    # the dark wedge becomes canvas: the mat simply runs out under the camera
    cols=['#a3c2cb','#acc9d0','#9bbcc6','#a8c6ce']
    for coat in range(2):
        groups={c:[] for c in cols}
        y=540
        while y<690:
            x=-20+j(30)
            while x<1220:
                top = 588-(588-552)*min(1,max(0,x/210)) if x<430 else 549+(x-430)*(674-549)/670
                if y>top-14:
                    tilt=0.03-0.08*x/1200
                    pl=[(x,y+j(2)),(x+60,y+60*tilt+j(2)),(x+125,y+125*tilt+j(2))]
                    groups[random.choice(cols)]+=clip(pl,80,0.85,seglen=260)
                x+=105+j(15)
            y+=20
        first=True
        for c,g in groups.items():
            if g: paint('flat',c,80,g,load=1,**({'note':'The dark wedge goes: the canvas runs on under the fighters'} if first and coat==0 else {})); first=False
        dry()
if stage=='light':
    dry()
    A=lambda col,size,pls,op,**kw: paint('airbrush',col,size,sum([clip(p,size,0.6,seglen=300,grow=0.35) for p in pls],[]),opacity=op,**kw)
    # falloff: far strip and corners sit darker, a pool of arena light in the middle
    A('#6f8c9b',120,[[(-10,horizon(0)+26),(480,horizon(480)+26),(1210,horizon(1200)+26)]],0.3,note='Arena light: a bright pool mid-canvas, falling off to the edges')
    A('#6f8c9b',70,[[(-10,horizon(0)+12),(480,horizon(480)+12),(1210,horizon(1200)+12)]],0.3)
    A('#d6eaec',330,[[(380,500),(600,490),(820,505)],[(450,560),(700,555)]],0.22)
    A('#7895a3',380,[[(-40,640),(120,700)],[(1100,690),(1240,600)],[(1180,450),(1240,560)]],0.3)
    A('#86a3af',260,[[(-30,430),(60,520)]],0.2)
    # the sky outside leaks a little colour onto the far canvas
    A('#f2b27a',130,[[(250,352),(430,348),(600,352)]],0.18)
    A('#8f7fb8',130,[[(800,372),(1000,378),(1200,392)]],0.14)
    # contact shadow where the padded rail meets the mat
    A('#33434e',34,[[(-10,horizon(0)+5),(480,horizon(480)+5),(1210,horizon(1200)+5)]],0.5)
if stage=='shadow':
    dry()
    A=lambda col,size,pls,op,**kw: paint('airbrush',col,size,sum([clip(p,size,0.6,seglen=300,grow=0.25) for p in pls],[]),opacity=op,**kw)
    # soft overhead-light shadows pooled under each fighter, darkest at the contact
    A('#4c6370',170,[[(300,655),(400,668),(520,662)]],0.28,note='Weight on the canvas: shadows pooled under the feet')
    A('#3a4d59',90,[[(340,668),(410,674),(480,670)]],0.4)
    A('#26333c',40,[[(372,673),(410,676),(452,674)]],0.5)
    A('#4c6370',200,[[(600,660),(720,672),(880,664)]],0.26)
    A('#3a4d59',110,[[(630,672),(720,676),(820,672)]],0.36)
    # the kicker's long shadow thrown across the mat under the raised leg
    A('#587080',120,[[(430,610),(520,590),(600,585)]],0.14)
    dry()
    # scuffs and wear: dry brush dragged along the weave
    sc=[]
    for _ in range(70):
        x=random.uniform(0,1150); y=random.uniform(370,670); L=random.uniform(40,120); t=0.03-0.08*x/1200
        sc+=clip([(x,y),(x+L/2,y+L/2*t+j(2)),(x+L,y+L*t)],40,0.4,seglen=260)
    paint('dry_brush','#c4dadf',40,sc[::2],load=0.35,opacity=0.5,note='Scuffs and wear in the canvas')
    paint('dry_brush','#8aa7b2',40,sc[1::2],load=0.35,opacity=0.45)
    dry()
    # octagon line again, a touch heavier as it nears us, passing behind the fighters
    paint('ink','#161a20',8,clip([(-10,419),(470,378)],8,0.8,seglen=110,grow=1.2)+clip([(470,378),(1010,405)],8,0.8,seglen=110,grow=1.2))
    paint('ink','#161a20',11,clip([(1010,405),(1210,473)],11,0.85,seglen=110,grow=1.2))
if stage=='fringe':
    dry()
    for coat in range(2):
        g=[]
        for (xa,xb) in ((325,490),(615,840)):
            y=540
            while y<682:
                g+=clip([(xa,y),((xa+xb)/2,y+j(1)),(xb,y)],22,0.85,seglen=200,grow=0.25)
                y+=6.5
        paint('filbert','#a3c2cb' if coat==0 else '#a9c7cf',22,g,load=1)
        dry()
if stage in ('remat','near','edge','shade'):
    g2=lambda x,y,cx,cy,sx,sy: np.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2)/2)
    def col(x,y):
        t=max(0,(y-horizon(x))/(675-horizon(x)))
        c=np.array([166.,196.,205.])
        c+=16*g2(x,y,600,520,380,130)
        c-=12*(1-t)
        c-=20*((x-600)/600)**2
        c+=np.array([30,6,-18])*np.exp(-t/0.14)*np.exp(-((x-420)/200)**2/2)
        c+=np.array([6,-8,14])*np.exp(-t/0.14)*np.exp(-((x-1000)/250)**2/2)
        s=0.55*np.exp(-t/0.04)                       # contact shadow under the rail
        s+=0.6*g2(x,y,405,668,125,30)+0.4*g2(x,y,412,676,48,11)   # kicker's planted foot
        s+=0.6*g2(x,y,725,674,170,32)+0.3*g2(x,y,725,680,80,12)  # his opponent
        s+=0.2*g2(x,y,540,618,140,22)                # under the raised leg
        s=min(0.85,s)
        c=c*(1-s)+np.array([52.,70.,84.])*s
        c+=j(3)
        q=np.clip(np.round(c/7)*7,0,255).astype(int)
        return '#%02x%02x%02x'%tuple(q)
    dry()
    groups={}
    if stage=='remat':
        size,grow,dy,L,brush=64,0.45,13,80,'flat'
        y=320
        while y<690:
            x=-30+j(25)
            while x<1220:
                if y>horizon(x)+7:
                    tl=0.03-0.08*x/1200
                    for s_ in clip([(x,y+j(2)),(x+L/2,y+L/2*tl+j(2)),(x+L,y+L*tl+j(2))],size,0.85,seglen=260,grow=grow):
                        mx,my=s_[1][0]/K,s_[1][1]/K
                        groups.setdefault(col(mx,my),[]).append(s_)
                x+=L*0.8
            y+=dy
    else:
        size,grow,dy,L,brush={'near':(18,0.12,5,34,'filbert'),'edge':(8,-1,2.4,18,'round'),'shade':(30,0.2,8,50,'filbert')}[stage]
        near=dil(70 if stage=='near' else 22) if stage!='shade' else None
        y=330
        while y<684:
            x=200 if stage!='shade' else -20
            while x<(1000 if stage!='shade' else 1215):
                if (near[int(min(1151,y*K)),int(min(2047,x*K))] if near is not None else (y>590 or y<horizon(x)+34)):
                    for s_ in clip([(x,y),(x+L/2,y),(x+L,y)],size,0.85,seglen=120,grow=grow):
                        mx,my=s_[1][0]/K,s_[1][1]/K
                        if my>horizon(mx)+6: groups.setdefault(col(mx,my),[]).append(s_)
                x+=L*0.85
            y+=dy
    print(len(groups),'colours',sum(map(len,groups.values())),'strokes')
    first=True
    for c in sorted(groups):
        paint(brush,c,size,groups[c],load=0.9,**({'note':'Repainting the canvas with real light on it: a bright pool, falloff, shadows under the feet'} if first and stage=='remat' else {})); first=False
    if stage in ('near','shade'):
        # soften everything wet-in-wet, along the weave
        b=[]
        y=345
        while y<684:
            b+=clip([(-10,y),(600,y+j(3)),(1210,y)],50,0.6,seglen=330,grow=0.5)
            y+=16
        paint('blender','#000000',50,b)

if stage=='shadow2':
    dry()
    A=lambda col,size,pls,op,**kw: paint('airbrush',col,size,sum([clip(p,size,0.7,seglen=300,grow=0.2) for p in pls],[]),opacity=op,**kw)
    for rep in range(2):
        A('#465c69',190,[[(290,662),(410,674),(540,666)]],0.8,**({'note':'Weight on the canvas: shadows pooled under the feet'} if rep==0 else {}))
        A('#465c69',220,[[(590,668),(725,678),(890,668)]],0.8)
    A('#2f3f4a',90,[[(345,672),(410,678),(480,673)]],0.9)
    A('#2f3f4a',110,[[(640,676),(725,680),(820,676)]],0.9)
    A('#1f2a32',36,[[(376,675),(412,678),(450,676)]],1)
    A('#5d7684',110,[[(440,612),(530,596),(610,590)]],0.6)
    A('#33434e',30,[[(-10,horizon(0)+4),(480,horizon(480)+4),(1210,horizon(1200)+4)]],0.9)
    dry()
    sc=[]
    for _ in range(46):
        x=random.uniform(0,1150); y=random.uniform(375,660); L=random.uniform(30,90); t=0.03-0.08*x/1200
        sc+=clip([(x,y),(x+L/2,y+L/2*t+j(2)),(x+L,y+L*t)],30,0.35,seglen=260)
    paint('dry_brush','#c9dde1',30,sc[::2],load=0.3,opacity=0.35,note='Scuffs and wear in the canvas')
    paint('dry_brush','#7f9ba7',30,sc[1::2],load=0.3,opacity=0.35)
    dry()
    paint('ink','#161a20',8,clip([(-10,419),(470,378)],8,0.8,seglen=110,grow=1.2)+clip([(470,378),(1010,405)],8,0.8,seglen=110,grow=1.2),note='The octagon line, back over the fresh canvas')
    paint('ink','#161a20',11,clip([(1010,405),(1210,473)],11,0.85,seglen=110,grow=1.2))

if stage=='line':
    dry()
    seg=lambda a,b,sz: clip([a,b],sz,0.85,seglen=90,grow=0.3)
    paint('round','#171b21',9,seg((-10,419),(470,378),9)+seg((470,378),(1010,405),9),load=1,note='The octagon line, in oil this time')
    paint('round','#171b21',12,seg((1010,405),(1210,473),12),load=1)
    dry()
    paint('round','#171b21',9,seg((-10,419),(470,378),9)+seg((470,378),(1010,405),9),load=1)
    paint('round','#171b21',12,seg((1010,405),(1210,473),12),load=1)
