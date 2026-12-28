// Peças da Mesbla: letreiro em letras soltas, janelas da foto, caixas, etiqueta e a torre do relógio. Usar depois de misto.js. Tudo depende só de t.
const inicio=()=>{c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.filter='none'};
const caso=k=>{const s=Math.sin(k*127.1+3.7)*43758.5453;return s-Math.floor(s)};
function topo(a=.82,h=360){c.save();const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,`rgba(16,10,6,${a})`);g.addColorStop(1,'rgba(16,10,6,0)');c.fillStyle=g;c.fillRect(0,0,L,h);c.restore()}
function baixo(a=.7,h=300){c.save();const g=c.createLinearGradient(0,A-h,0,A);g.addColorStop(0,'rgba(16,10,6,0)');g.addColorStop(1,`rgba(16,10,6,${a})`);c.fillStyle=g;c.fillRect(0,A-h,L,h);c.restore()}
function foto(img,X,Y,z){c.save();c.imageSmoothingQuality='high';c.translate(960,540);c.scale(z,z);c.translate(-X,-Y);c.drawImage(img,0,0);c.restore()}
function copia(img,x,y,h,ang,a=1){if(a<=0)return;const w=h*img.width/img.height;c.save();c.globalAlpha*=a;c.translate(x,y);c.rotate(ang);c.save();c.shadowColor='rgba(0,0,0,.75)';c.shadowBlur=60;c.shadowOffsetY=22;c.fillStyle='#EDE6D3';c.fillRect(-w/2-22,-h/2-22,w+44,h+44);c.restore();c.imageSmoothingQuality='high';c.drawImage(img,-w/2,-h/2,w,h);c.restore()}
let GRAO;function grao(t,a=.1){if(!GRAO){GRAO=document.createElement('canvas');GRAO.width=GRAO.height=512;const q=GRAO.getContext('2d'),d=q.createImageData(512,512);let s=7;for(let i=0;i<d.data.length;i+=4){s=(s*16807)%2147483647;const v=s%256;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255}q.putImageData(d,0,0)}const f=Math.floor(t*12);c.save();c.globalCompositeOperation='overlay';c.globalAlpha=a;const ox=-caso(f)*500,oy=-caso(f+9)*500;for(let x=ox;x<L;x+=512)for(let y=oy;y<A;y+=512)c.drawImage(GRAO,x,y);c.restore()}
function palco(a='#4A3B22',b='#100C07',x=960,y=430){const g=c.createRadialGradient(x,y,80,x,y+80,1150);g.addColorStop(0,a);g.addColorStop(1,b);c.fillStyle=g;c.fillRect(0,0,L,A)}
function acesa(x,y,w,h,a,cor='#FFC978'){if(a<=0)return;c.save();c.globalCompositeOperation='screen';c.globalAlpha*=a;c.fillStyle=cor;c.shadowColor=cor;c.shadowBlur=26;c.fillRect(x-w/2,y-h/2,w,h);c.restore()}
function naFoto(X,Y,z,f){c.save();c.translate(960,540);c.scale(z,z);c.translate(-X,-Y);f();c.restore()}
const VERM='#C4261C',CREME='#F1E9D3';
// janela da fachada na foto de Campinas (linha k de cima para baixo, coluna j)
function janelaFoto(k,j){const s=1.44,xe=123-3.1*k,ye=515+117*k,xd=735-1.2*k,yd=433+121*k,u=(j+.5)/8;return[lig(xe,xd,u)*s,(lig(ye,yd,u)+38)*s,62*s,62*s]}
function janelasFoto(forca){for(let k=0;k<11;k++)for(let j=0;j<8;j++){const a=forca(k,j);if(a>0){const [x,y,w,h]=janelaFoto(k,j);acesa(x,y,w,h,a)}}}
// letreiro de 1968 recortado em letras: M e s b l a
const CORTES=[[[-20,-20],[-20,740]],[[900,-20],[840,100],[690,740]],[[965,-20],[900,500],[900,740]],[[1330,-20],[1290,100],[1203,340],[1190,385],[1140,600],[1130,740]],[[1585,-20],[1440,390],[1400,440],[1370,740]],[[1765,-20],[1720,200],[1640,370],[1585,520],[1575,740]],[[1940,-20],[1940,740]]];
const MEIO=[[430,340],[800,480],[1040,480],[1330,360],[1540,370],[1740,480]];
let PINTADO={};function pintado(img,cor){if(!PINTADO[cor]){const k=document.createElement('canvas');k.width=img.width;k.height=img.height;const q=k.getContext('2d');q.drawImage(img,0,0);q.globalCompositeOperation='source-in';q.fillStyle=cor;q.fillRect(0,0,k.width,k.height);PINTADO[cor]=k}return PINTADO[cor]}
// desenha a letra i do letreiro; (x,y) é o canto do letreiro inteiro, e a escala, dx/dy/ang o quanto a letra saiu do lugar
function letra(img,i,x,y,e,cor,dx=0,dy=0,ang=0,a=1){if(a<=0)return;const p=CORTES[i],q=CORTES[i+1],[mx,my]=MEIO[i];c.save();c.globalAlpha*=a;c.translate(x+dx,y+dy);c.scale(e,e);c.translate(mx,my);c.rotate(ang);c.translate(-mx,-my);c.beginPath();p.forEach(([X,Y],k)=>k?c.lineTo(X,Y):c.moveTo(X,Y));[...q].reverse().forEach(([X,Y])=>c.lineTo(X,Y));c.closePath();c.clip();c.drawImage(pintado(img,cor),0,0);c.restore()}
// caixa de papelão com a marca
function caixa(img,x,y,w,h,k=0,a=1){if(a<=0)return;c.save();c.globalAlpha*=a;const g=c.createLinearGradient(x,y,x,y+h),v=caso(k)*.25;g.addColorStop(0,mist('#C79A62','#A87C48',v*3));g.addColorStop(1,'#7E5930');c.fillStyle=g;c.fillRect(x+2,y+2,w-4,h-4);c.fillStyle='rgba(240,214,160,.5)';c.fillRect(x+w*.44,y+2,w*.12,h-4);c.strokeStyle='rgba(40,24,10,.75)';c.lineWidth=3;c.strokeRect(x+2,y+2,w-4,h-4);const e=w*.5/1920;if(img)c.drawImage(pintado(img,VERM),x+w*.25,y+h*.42,1920*e,716*e);c.restore()}
// etiqueta de preço pendurada pelo furo em (x,y)
function etiqueta(x,y,s,ang,corpo,cor=CREME,a=1){if(a<=0)return;c.save();c.globalAlpha*=a;c.translate(x,y);c.rotate(ang);c.scale(s,s);c.strokeStyle='#8A7A5C';c.lineWidth=5;c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(-20,-90,30,-220);c.stroke();c.save();c.shadowColor='rgba(0,0,0,.6)';c.shadowBlur=30;c.shadowOffsetY=12;c.fillStyle=cor;c.beginPath();c.moveTo(-70,-30);c.lineTo(70,-30);c.lineTo(230,70);c.lineTo(230,330);c.lineTo(-230,330);c.lineTo(-230,70);c.closePath();c.fill();c.restore();c.fillStyle='#2A1C10';c.beginPath();c.arc(0,0,15,0,7);c.fill();corpo();c.restore()}
function texto(txt,x,y,tam,cor,a,al='center'){escrita(txt,x,y,tam,cor,a,al,'DejaVu Sans')}
// prédio da rua do Passeio (recriação): 191 janelas, torre com relógio. luz: força do relógio; hora: ângulo; acesas: quantas janelas
const TORRE={x:1230,y:250,r:92};
function predio(t,o){const T=TORRE,noite=1-(o.dia||0);
 const g=c.createLinearGradient(0,0,0,A);g.addColorStop(0,mist('#E0905A','#0B1226',noite));g.addColorStop(.7,mist('#F6C98A','#26304F',noite));g.addColorStop(1,mist('#F6DDB0','#3C3A52',noite));c.fillStyle=g;c.fillRect(-900,-700,3800,2600);
 for(let k=0;k<70;k++){c.globalAlpha=noite*(.25+.5*Math.abs(Math.sin(t*.8+k*2)));c.fillStyle='#F6EDD0';const y=caso(k+50)*560-160;c.fillRect(caso(k)*2300-150,y,3,3)}c.globalAlpha=1;
 c.fillStyle=mist('#A9714E','#141A30',noite);for(let k=0;k<20;k++){const h=150+caso(k+9)*250;c.fillRect(-200+k*130,1080-h,122,h+200)}
 const cor=mist('#D9B98A','#4A4A60',noite),esc=mist('#A97F55','#2F3048',noite),claro=mist('#F2DDB4','#6A6982',noite);
 const bloco=(x,y,w,h)=>{const q=c.createLinearGradient(x,0,x+w,0);q.addColorStop(0,claro);q.addColorStop(.35,cor);q.addColorStop(1,esc);c.fillStyle=q;c.fillRect(x,y,w,h);c.fillStyle=claro;c.fillRect(x-10,y-10,w+20,14)};
 bloco(690,560,1080,640);bloco(870,500,720,700);bloco(1080,130,300,1000);bloco(1115,92,230,46);bloco(1160,50,140,46);
 c.fillStyle=claro;c.fillRect(1226,-60,8,112);
 c.fillStyle='rgba(255,240,200,.10)';for(const x of [1096,1356])c.fillRect(x,370,8,760);
 // 5x3 na torre e 16x11 no corpo: 191 janelas
 let n=0;const lista=[];for(let k=0;k<5;k++)for(let j=0;j<3;j++)lista.push([1128+j*72,376+k*26,50,16]);
 for(let k=0;k<11;k++)for(let j=0;j<16;j++)lista.push([708+j*66,582+k*44,44,28]);
 const ordem=lista.map((_,i)=>i).sort((a,b)=>caso(a+3)-caso(b+3)),q=o.acesas||0;
 ordem.forEach((i,p)=>{const [x,y,w,h]=lista[i],a=Math.max(0,Math.min(1,q-p));c.fillStyle=mist('#6B5138','#191C30',noite);c.fillRect(x,y,w,h);if(a>0){c.save();c.globalAlpha=a;c.fillStyle=caso(i)>.5?'#FFD488':'#FFC46A';c.shadowColor='#FFB44A';c.shadowBlur=14;c.fillRect(x,y,w,h);c.restore()}c.fillStyle=esc;c.fillRect(x+w/2-1.5,y,3,h)});
 // relógio
 const l=o.luz;if(l>0)brilho(T.x,T.y,460,'#FFD98A',.55*l);
 c.fillStyle=esc;c.beginPath();c.arc(T.x,T.y,T.r+14,0,7);c.fill();c.fillStyle=mist('#3A3D52','#FFF1C8',l);c.beginPath();c.arc(T.x,T.y,T.r,0,7);c.fill();
 c.save();c.translate(T.x,T.y);c.fillStyle=c.strokeStyle=mist('#14162A','#3A2412',l);for(let k=0;k<12;k++){c.save();c.rotate(k*PI/6);c.fillRect(-3.5,-T.r+8,7,k%3?12:22);c.restore()}
 c.lineCap='round';for(const [an,le,w] of [[o.hora/12,44,9],[o.hora,70,6]]){c.save();c.rotate(an);c.lineWidth=w;c.beginPath();c.moveTo(0,10);c.lineTo(0,-le);c.stroke();c.restore()}c.beginPath();c.arc(0,0,8,0,7);c.fill();c.restore()}
