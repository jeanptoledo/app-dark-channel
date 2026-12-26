// Peças dos desenhos com imagens reais: luz, poeira, vozes, câmera e crédito da obra. Tudo depende só de t.
let c=document.getElementById('tela').getContext('2d');
const PAPEL='#E9DFC7',TINTA='#24180F',OURO='#B08D4A',AGUA='#6F8F8C',PI=Math.PI;
const BRASA='#D88A3D',SANGUE='#8E3325',CLARO='#F3EBD6',CINZA='#CFC5AB';
const L=1920,A=1080;
function ss(a,b,x){let k=Math.max(0,Math.min(1,(x-a)/(b-a)));return k*k*(3-2*k);}
function suave(a,b,x){let k=Math.max(0,Math.min(1,(x-a)/(b-a)));return k<0.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;}
function hexa(h){const n=parseInt(h.slice(1),16);return[n>>16,(n>>8)&255,n&255]}
function mist(a,b,k){const p=hexa(a),q=hexa(b);return`rgb(${p.map((v,i)=>Math.round(lig(v,q[i],k))).join(',')})`}
function brilho(x,y,r,cor,a){const [R,G,B]=hexa(cor);const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,`rgba(${R},${G},${B},${a})`);g.addColorStop(.45,`rgba(${R},${G},${B},${a*.38})`);g.addColorStop(1,`rgba(${R},${G},${B},0)`);c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)}
function escrita(txt,x,y,tam,cor,a,al='left',f='DejaVu Serif',peso='bold'){if(a<=0)return;c.save();c.globalAlpha=a;c.fillStyle=cor;c.textAlign=al;c.textBaseline='alphabetic';c.font=`${peso} ${tam}px "${f}", serif`;c.fillText(txt,x,y);c.restore()}
function hach(y0,y1,cor,a,p=15){c.save();c.globalAlpha=a;c.strokeStyle=cor;c.lineWidth=2;for(let y=y0;y<y1;y+=p){c.beginPath();c.moveTo(-60,y);c.lineTo(1980,y);c.stroke()}c.restore()}
function camera(z,x,y,f){c.save();c.translate(960,540);c.scale(z,z);c.translate(-x,-y);f();c.restore()}
const lig=(a,b,k)=>a+(b-a)*k;
function credito(t,txt,a=1){if(a<=0)return;c.save();c.globalAlpha=a*.92;c.font='italic 30px "DejaVu Serif"';c.textAlign='right';const w=c.measureText(txt).width;c.fillStyle='rgba(24,16,10,.72)';c.fillRect(1866-w-22,36,w+44,50);c.fillStyle=CLARO;c.fillText(txt,1866,71);c.restore()}
function poeira(t,cor='#F0D9A0',n=34,a=.42){for(let k=0;k<n;k++){const x=((k*211+t*(9+k%7*3))%2040)-60,y=((k*137-t*(6+k%5*2))%1120+1120)%1120-20;c.save();c.globalAlpha=a*(.35+.65*Math.abs(Math.sin(t*.9+k)));c.fillStyle=cor;c.beginPath();c.arc(x+18*Math.sin(t*.7+k),y,1.3+(k%4)*.7,0,7);c.fill();c.restore()}}
function passaros(t,x,y,s,cor){for(let k=0;k<6;k++){const X=x+t*46+k*58+(k%2)*22,Y=y+(k%3)*30+k*7+8*Math.sin(t*1.3+k),b=Math.sin(t*8+k*1.4)*11;c.save();c.translate(X,Y);c.scale(s,s);c.strokeStyle=cor;c.lineWidth=3.4;c.lineCap='round';c.beginPath();c.moveTo(-19,-b);c.quadraticCurveTo(-8,-9,0,0);c.quadraticCurveTo(8,-9,19,-b);c.stroke();c.restore()}}
// carrega as imagens: const I=imagens({nome:'arquivo.webp'})
function imagens(m){const I={};for(const k in m){I[k]=new Image();I[k].src=m[k]}window.pronto=()=>Promise.all(Object.values(I).map(x=>x.decode()));return I}
function vinheta(){const g=c.createRadialGradient(960,520,620,960,540,1250);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(12,8,4,.42)');c.fillStyle=g;c.fillRect(0,0,L,A)}
// linha de voz que sobe de (x,y) por h pixels; a=força, f=fase, cor
function voz(x,y,h,t,a,f,cor){if(a<=0)return;for(let m=0;m<2;m++){const H=h*Math.min(1,a*1.4);c.save();c.lineCap='round';c.lineJoin='round';c.beginPath();for(let k=0;k<=40;k++){const u=k/40,X=x+(m?1:-1)*u*16+u*28*Math.sin(2*PI*(1.35*u-t*.62)+f+m*.8),Y=y-u*H;k?c.lineTo(X,Y):c.moveTo(X,Y)}for(const [q,al,w] of [['#3A2210',.75,m?6.5:9],[m?CLARO:cor,1,m?3:5]]){const [R,G,B]=hexa(q),g=c.createLinearGradient(0,y,0,y-H);g.addColorStop(0,`rgba(${R},${G},${B},${al*a})`);g.addColorStop(.6,`rgba(${R},${G},${B},${al*a*.8})`);g.addColorStop(1,`rgba(${R},${G},${B},0)`);c.strokeStyle=g;c.lineWidth=w;c.stroke()}c.restore()}}
