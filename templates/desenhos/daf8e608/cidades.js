// Peças das cidades espanholas do Paraná: mapas, rios, balsas e maquete. Usar depois de misto.js e cenario.js. Tudo depende só de t.
const MAO='Petit Formal Script';
const fonte=()=>{const p=window.pronto;window.pronto=async()=>{await document.fonts.load('80px "Petit Formal Script"');if(p)await p()}};
const inicio=()=>{c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.filter='none'};
const caso=k=>{const s=Math.sin(k*127.1+3.7)*43758.5453;return s-Math.floor(s)};
function topo(a=.82,h=360){c.save();const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,`rgba(16,10,6,${a})`);g.addColorStop(1,'rgba(16,10,6,0)');c.fillStyle=g;c.fillRect(0,0,L,h);c.restore()}
function baixo(a=.7,h=300){c.save();const g=c.createLinearGradient(0,A-h,0,A);g.addColorStop(0,'rgba(16,10,6,0)');g.addColorStop(1,`rgba(16,10,6,${a})`);c.fillStyle=g;c.fillRect(0,A-h,L,h);c.restore()}
function mao(txt,x,y,tam,cor,a,b,t){if(t<a)return;c.save();c.beginPath();c.rect(x-30,y-tam*1.4,lig(0,tam*txt.length*.72+60,ss(a,b,t)),tam*2.2);c.clip();escrita(txt,x,y,tam,cor,1,'left',MAO,'normal');c.restore()}
function foto(img,X,Y,z){c.save();c.imageSmoothingQuality='high';c.translate(960,540);c.scale(z,z);c.translate(-X,-Y);c.drawImage(img,0,0);c.restore()}
function copia(img,x,y,h,ang,a=1){if(a<=0)return;const w=h*img.width/img.height;c.save();c.globalAlpha*=a;c.translate(x,y);c.rotate(ang);c.save();c.shadowColor='rgba(0,0,0,.75)';c.shadowBlur=60;c.shadowOffsetY=22;c.fillStyle='#EDE6D3';c.fillRect(-w/2-22,-h/2-22,w+44,h+44);c.restore();c.imageSmoothingQuality='high';c.drawImage(img,-w/2,-h/2,w,h);c.restore()}
function palco(a='#4A3B22',b='#100C07',x=960,y=430){const g=c.createRadialGradient(x,y,80,x,y+80,1150);g.addColorStop(0,a);g.addColorStop(1,b);c.fillStyle=g;c.fillRect(0,0,L,A)}
const proj=(la,lo,z,cx=960,cy=540)=>([a,o])=>[cx+(o-lo)*z,cy-(a-la)*z];
const linha=(R,P)=>curva(R.map(P),false).map(([x,y],i)=>[x+5*Math.sin(i*.55)+3*Math.sin(i*1.3),y+4*Math.sin(i*.7+1)]);
function risca(p,g,cor,e,a=1,pont=0){const m=Math.floor((p.length-1)*Math.max(0,Math.min(1,g)));if(m<1||a<=0)return null;c.save();c.globalAlpha*=a;c.strokeStyle=cor;c.lineWidth=e;c.lineCap='round';c.lineJoin='round';if(pont)c.setLineDash([e*.2,e*2.6]);c.beginPath();for(let i=0;i<=m;i++)i?c.lineTo(...p[i]):c.moveTo(...p[i]);c.stroke();c.restore();return p[m]}
function nomeRio(txt,x,y,cor,a,tam=40){escrita(txt,x,y,tam,cor,a,'center','DejaVu Serif','italic')}
const agua=(x,t)=>640+26*Math.sin(x*.006+t*1.7)+12*Math.sin(x*.017-t*2.6);
function corredeira(t,k=1){const g=c.createLinearGradient(0,560,0,1080);g.addColorStop(0,'#2C4438');g.addColorStop(.5,'#1B2C27');g.addColorStop(1,'#0C1412');c.fillStyle=g;c.beginPath();c.moveTo(-10,1100);for(let x=-10;x<=1930;x+=12)c.lineTo(x,agua(x,t));c.lineTo(1930,1100);c.fill();c.save();c.lineCap='round';for(let j=0;j<150;j++){const v=360+300*caso(j),d=caso(j+40),x=((caso(j+7)*2300+t*v*(.6+d))%2300)-190,y=agua(x,t)+14+d*d*420,l=30+110*caso(j+3)*(.4+d);c.globalAlpha=(.12+.4*caso(j+9))*k;c.strokeStyle='#D9E6DC';c.lineWidth=1.6+5*d*caso(j+2);c.beginPath();c.moveTo(x-l,agua(x-l,t)-agua(x,t)+y);c.quadraticCurveTo(x-l*.4,y-6,x,y);c.stroke()}c.restore()}
function margem(t,y,cor='#0D1510',cor2='#1A271E'){for(const [d,co,s] of [[-46,cor2,1.3],[0,cor,1]]){c.fillStyle=co;c.beginPath();c.moveTo(-160,y+60);for(let x=-160;x<=2140;x+=10){const h=70+60*Math.sin(x*.0061+d)+34*Math.sin(x*.019+d*2)+16*Math.sin(x*.071+d)+9*Math.sin(x*.16);c.lineTo(x,y+d-h*s-60)}c.lineTo(2140,y+60);c.fill()}c.save();c.strokeStyle='#2B3A2E';c.lineCap='round';for(let k=0;k<26;k++){const x=caso(k+70)*1920,h=170+170*caso(k+4);c.globalAlpha=.5;c.lineWidth=5+7*caso(k);c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+8,y-h*.5,x+14*(caso(k+9)-.5),y-h);c.stroke()}c.restore()}
function naFoto(X,Y,z,f){c.save();c.translate(960,540);c.scale(z,z);c.translate(-X,-Y);f();c.restore()}
// Guairá em [lat, lon], simplificado (esquema)
const RIO={parana:[[-19.6,-50.9],[-20.65,-51.5],[-21.6,-52.1],[-22.65,-53.1],[-23.3,-53.72],[-24.05,-54.25],[-24.8,-54.4],[-25.6,-54.6],[-26.3,-54.75],[-27,-55.35],[-27.4,-56],[-27.45,-57],[-27.3,-58.6]],
 panema:[[-23.4,-49.2],[-22.95,-50.2],[-22.7,-51],[-22.6,-51.9],[-22.5,-52.6],[-22.65,-53.1]],
 ivai:[[-25.2,-51.1],[-24.6,-51.35],[-23.95,-51.95],[-23.55,-52.25],[-23.2,-52.8],[-23.3,-53.72]],
 piquiri:[[-25.1,-52.2],[-24.75,-52.65],[-24.5,-53.1],[-24.15,-53.65],[-24.05,-54.25]],
 iguacu:[[-25.5,-49.2],[-25.95,-50.4],[-26.1,-51.2],[-25.7,-52.1],[-25.45,-53.2],[-25.6,-54.6]],
 tiete:[[-23.5,-46.4],[-23.1,-47.6],[-22.4,-48.6],[-21.6,-49.6],[-21,-50.7],[-20.65,-51.5]],
 paraguai:[[-19.5,-57.9],[-22,-57.9],[-23.4,-57.4],[-25.3,-57.65],[-26.5,-58.1],[-27.3,-58.6]]};
const LUGAR={real:[-24.05,-54.12],rica1:[-24.67,-52.57],rica2:[-23.95,-51.95],loreto:[-22.62,-51.8],quedas:[-24.1,-54.3],mini:[-27.2,-55.45],vpar:[-25.78,-56.45],camargo:[-23.55,-52.25]};
const costa=[[-23.9,-45],[-24,-46.4],[-24.7,-47.4],[-25.4,-48.3],[-26.2,-48.6],[-27.4,-48.6],[-28.6,-48.9],[-29.5,-49.8]];
// papel com rios; f = quanto dos rios já apareceu; noite = 0 claro, 1 escuro
function mapa(P,z,f=1,noite=0){const g=c.createRadialGradient(960,460,200,960,540,1250);g.addColorStop(0,mist('#EBDDBB','#5B4C34',noite));g.addColorStop(1,mist('#B99C6C','#1C150D',noite));c.fillStyle=g;c.fillRect(0,0,L,A);
 for(let k=0;k<44;k++)brilho(caso(k+3)*1920,caso(k+9)*1080,60+caso(k+5)*240,'#8A6636',(.06+.06*caso(k))*(1-noite*.6));
 c.save();c.strokeStyle='rgba(90,62,30,.24)';c.lineWidth=2;for(let a=-32;a<=-16;a+=2){const y=P([a,-54])[1];c.beginPath();c.moveTo(0,y);c.lineTo(L,y);c.stroke()}for(let o=-64;o<=-42;o+=2){const x=P([-24,o])[0];c.beginPath();c.moveTo(x,0);c.lineTo(x,A);c.stroke()}
 // mar
 const m=linha(costa,P);c.beginPath();m.forEach((q,i)=>i?c.lineTo(...q):c.moveTo(...q));c.lineTo(3000,m.at(-1)[1]);c.lineTo(3000,m[0][1]);c.fillStyle=mist('#9DB0A4','#1B2A2C',noite);c.fill();c.strokeStyle=mist('#5B4526','#0E0B07',noite);c.lineWidth=4;c.stroke();
 // árvores miúdas, como nos mapas antigos
 c.strokeStyle=c.fillStyle=mist('#6F7746','#2A2F1C',noite);c.lineWidth=2.4;for(let k=0;k<150;k++){const [x,y]=P([-21.6-5*caso(k+300),-54-(-4.6)*caso(k+500)]);const s=z/170;c.globalAlpha=.5;c.beginPath();c.arc(x,y,7*s,0,7);c.fill();c.beginPath();c.moveTo(x,y);c.lineTo(x,y+15*s);c.moveTo(x-7*s,y+15*s);c.lineTo(x+9*s,y+15*s);c.stroke()}c.restore();
 for(const [n,e] of [['paraguai',1],['parana',1.5],['tiete',.8],['panema',.8],['ivai',.8],['piquiri',.7],['iguacu',.8]]){const p=linha(RIO[n],P);risca(p,f,mist('#3F5C62','#0F1D20',noite),15*e);risca(p,f,mist('#7FA3A3','#33555A',noite),9*e)}}
function ponto(P,q,a,cor='#8E3325',luzA=0){if(a<=0)return;const [x,y]=P(q);c.save();c.globalAlpha=a;if(luzA>0){c.save();c.globalCompositeOperation='screen';brilho(x,y,130,'#FFC36B',.9*luzA);c.restore()}c.fillStyle=luzA>.3?'#FFE6AE':cor;c.strokeStyle='#24180F';c.lineWidth=4;c.beginPath();c.arc(x,y,14,0,7);c.fill();c.stroke();c.restore()}
// nome com contorno de papel, para ler em cima de rios
function nome(txt,x,y,tam,cor,a,al='center',halo='rgba(235,221,187,.9)',f='DejaVu Serif',peso='bold'){if(a<=0)return;c.save();c.globalAlpha=a;c.font=`${peso} ${tam}px "${f}", serif`;c.textAlign=al;c.lineJoin='round';c.strokeStyle=halo;c.lineWidth=tam*.24;c.strokeText(txt,x,y);c.fillStyle=cor;c.fillText(txt,x,y);c.restore()}
// ruas da maquete, em coordenadas da imagem (1920 x 1380)
const RUAS=[[[480,60],[462,612]],[[637,60],[619,640]],[[787,100],[782,596]],[[948,115],[946,596]],[[1111,115],[1113,520]],[[330,188],[1180,192]],[[330,348],[1280,363]],[[315,514],[1280,524]]].map(r=>{const e=1920/1300,[a,b]=r.map(p=>[p[0]*e,p[1]*e]);return Array.from({length:61},(_,k)=>[lig(a[0],b[0],k/60),lig(a[1],b[1],k/60)])});
// balsa vista de cima: toras amarradas, gente e trouxas
function balsa(x,y,s,ang,k){c.save();c.translate(x,y);c.rotate(ang);c.scale(s,s);c.fillStyle='rgba(10,20,18,.4)';c.fillRect(-20,-8,46,24);c.fillStyle=['#9A7443','#86643A','#A98350'][k%3];c.fillRect(-23,-11,46,22);c.fillStyle='rgba(40,24,10,.55)';for(const d of [-5.5,0,5.5])c.fillRect(-23,d-.8,46,1.6);c.fillStyle='#2A1A0E';for(let j=0;j<6;j++){c.beginPath();c.arc(-16+j*6.2+2*caso(k+j),-5+10*caso(k*3+j),2.7,0,7);c.fill()}c.fillStyle='#D8C49A';c.fillRect(4+8*caso(k),-3,6,5);c.restore()}
// povoados jesuítas do Guairá (posições de esquema) e bandeiras que vêm de São Paulo: g = avanço, a = força
const SP=[-23.55,-46.63],POVOS=[[-22.62,-51.8],[-22.75,-51.3],[-23.7,-51.2],[-24.1,-50.9],[-24.5,-51.3],[-23.3,-51.5],[-24.9,-51.9],[-25.2,-51.6],[-24.35,-52.1],[-25.1,-52.9],[-23.6,-52.9],[-24.6,-53.6]];
function povoado(P,q,s,vida){const [x,y]=P(q);if(vida>0){c.save();c.globalCompositeOperation='screen';brilho(x,y,70*s,'#FFC36B',.7*vida);c.restore()}c.save();c.translate(x,y);c.scale(s,s);c.fillStyle=mist('#4A3E30','#8E3325',vida);c.strokeStyle='#1A120A';c.lineWidth=3;c.beginPath();c.rect(-15,-10,30,20);c.fill();c.stroke();c.beginPath();c.moveTo(-20,-10);c.lineTo(0,-28);c.lineTo(20,-10);c.closePath();c.fill();c.stroke();c.lineWidth=4;c.strokeStyle=vida>.4?'#FFE6AE':'#6B5B45';c.beginPath();c.moveTo(0,-48);c.lineTo(0,-28);c.moveTo(-7,-41);c.lineTo(7,-41);c.stroke();c.restore()}
function bandeira(P,alvo,g,a,k=0){const [x0,y0]=P(SP),[x1,y1]=P(alvo),C=[];for(let i=0;i<=60;i++){const v=i/60;C.push([lig(x0,x1,v),lig(y0,y1,v)+(k-1)*90*Math.sin(v*PI)])}const f=risca(C,g,'#B8402E',9,a);if(f&&g>.02){const h=C[Math.max(0,Math.floor(60*g)-2)],n=Math.atan2(f[1]-h[1],f[0]-h[0]);c.save();c.globalAlpha=a;c.translate(...f);c.rotate(n);c.fillStyle='#B8402E';c.beginPath();c.moveTo(26,0);c.lineTo(-14,-18);c.lineTo(-14,18);c.fill();c.restore()}}
// imagem em pé dos Shorts (window.VERT): mostra o miolo do quadro ampliado; os textos ficam entre y 253 e 703 e x 660 e 1134
const V=!!window.VERT;
function emPe(cx=960){if(V)c.setTransform(1.7778,0,0,1.7778,540-cx*1.7778,0)}
function titulo(a,b,qa,qb,ta=66,tb=50){if(V){escrita(a,900,296,Math.min(44,700/a.length),CLARO,qa,'center');if(b)escrita(b,900,342,Math.min(32,640/b.length),'#FFD98A',qb,'center')}else{escrita(a,90,165,ta,CLARO,qa);if(b)escrita(b,90,240,tb,'#FFD98A',qb)}}
const alto=()=>{topo(V?.9:.72,V?460:320)};
function barraca(x,y,s,a){if(a<=0)return;c.save();c.globalAlpha*=a;c.translate(x,y);c.scale(s,s);c.save();c.globalCompositeOperation='screen';brilho(0,4,46,'#FF9A45',.55);c.restore();c.fillStyle='#5A2A1C';c.strokeStyle='#180D07';c.lineWidth=3;c.beginPath();c.moveTo(-24,14);c.lineTo(0,-22);c.lineTo(24,14);c.closePath();c.fill();c.stroke();c.fillStyle='#180D07';c.beginPath();c.moveTo(-7,14);c.lineTo(0,-4);c.lineTo(7,14);c.fill();c.restore()}
function chapeu(x,y,h,cor){c.save();c.translate(x,y);c.scale(h/100,h/100);c.fillStyle=cor;c.beginPath();c.ellipse(0,-84,25,5.5,-.06,0,7);c.fill();c.beginPath();c.moveTo(-12,-85);c.quadraticCurveTo(-10,-101,0,-100);c.quadraticCurveTo(11,-101,12,-85);c.fill();c.beginPath();c.ellipse(0,-76,9,11,0,0,7);c.fill();c.beginPath();c.moveTo(-9,-66);c.quadraticCurveTo(-27,-60,-28,-20);c.lineTo(-24,4);c.lineTo(24,4);c.lineTo(28,-20);c.quadraticCurveTo(27,-60,9,-66);c.fill();c.restore()}
