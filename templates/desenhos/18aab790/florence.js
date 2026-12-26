// Peças do Florence: rótulos (recriação), papel, feixe de sol, íris e quarto escuro
const MAO='Petit Formal Script';
const fonte=()=>{const p=window.pronto;window.pronto=async()=>{await document.fonts.load('80px "Petit Formal Script"');await p()}};
const inicio=()=>{c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.filter='none'};
const NOMES=['Quina','Camomila','Arnica','Ruibarbo','Cânfora','Sene','Ipecacuanha','Bórax','Alfazema'];
// um rótulo de botica com moldura; tinta = cor do traço
function rotulo(x,y,w,h,nome,cor,a){if(a<=0)return;c.save();c.globalAlpha=a;c.translate(x,y);c.strokeStyle=c.fillStyle=cor;c.lineWidth=5;c.strokeRect(-w/2,-h/2,w,h);c.lineWidth=1.6;c.strokeRect(-w/2+10,-h/2+10,w-20,h-20);
 for(const [i,j] of [[-1,-1],[1,-1],[-1,1],[1,1]]){c.save();c.translate(i*(w/2-30),j*(h/2-30));c.scale(-i,-j);c.lineWidth=2.4;c.beginPath();c.arc(0,0,11,0,PI*1.5);c.stroke();c.beginPath();c.moveTo(4,14);c.quadraticCurveTo(26,16,34,2);c.moveTo(14,4);c.quadraticCurveTo(16,26,2,34);c.stroke();c.restore()}
 c.lineWidth=2;for(const j of [-1,1]){c.beginPath();c.moveTo(-w*.24,j*h*.23);c.quadraticCurveTo(0,j*h*.33,w*.24,j*h*.23);c.stroke();c.beginPath();c.arc(0,j*h*.33,4,0,7);c.fill()}
 c.textAlign='center';c.textBaseline='middle';let s=Math.min(46,h*.24);c.font=`bold ${s}px "DejaVu Serif"`;const m=c.measureText(nome).width;if(m>w-56){s*=(w-56)/m;c.font=`bold ${s}px "DejaVu Serif"`}c.fillText(nome,0,2);c.restore()}
// folha com 9 rótulos centrada em 0,0; r de 0 a 1 revela um a um; neg = negativo (tinta clara no papel escuro)
function folhaRotulos(r,neg=0){const W=880,H=660,pap=mist('#E8DCC0','#3A2A3A',neg),tin=mist('#4A2630','#E9DCC6',neg);c.save();c.shadowColor='rgba(0,0,0,.6)';c.shadowBlur=46;c.shadowOffsetY=20;c.fillStyle=pap;c.fillRect(-W/2,-H/2,W,H);c.restore();
 c.save();c.beginPath();c.rect(-W/2,-H/2,W,H);c.clip();for(let k=0;k<46;k++){c.fillStyle=k%3?'rgba(120,80,60,.018)':'rgba(255,250,230,.03)';c.beginPath();c.ellipse((k*197)%W-W/2,(k*131)%H-H/2,40+(k%5)*26,24+(k%4)*18,k,0,7);c.fill()}c.restore();
 for(let k=0;k<9;k++)rotulo((k%3-1)*282,(Math.floor(k/3)-1)*206,252,176,NOMES[k],tin,.95*ss(k*.075,k*.075+.38,r))}
// feixe de sol que entra do alto, da esquerda
function feixe(x0,x1,xa,xb,y1,a,cor='#FFE2A0'){if(a<=0)return;const [R,G,B]=hexa(cor);c.save();c.globalCompositeOperation='screen';const g=c.createLinearGradient(0,-40,0,y1);g.addColorStop(0,`rgba(${R},${G},${B},${.62*a})`);g.addColorStop(1,`rgba(${R},${G},${B},${.12*a})`);c.fillStyle=g;c.filter='blur(14px)';c.beginPath();c.moveTo(x0,-40);c.lineTo(x1,-40);c.lineTo(xb,y1);c.lineTo(xa,y1);c.closePath();c.fill();c.restore()}
// foto numa cartela de papel, com nome
function cartela(im,x,y,w,rot,a,nome){if(a<=0)return;const h=w*im.height/im.width;c.save();c.globalAlpha=a;c.translate(x,y);c.rotate(rot);c.shadowColor='rgba(0,0,0,.65)';c.shadowBlur=44;c.shadowOffsetY=16;c.fillStyle='#F1E8D2';c.fillRect(-w/2-14,-h/2-14,w+28,h+28+(nome?58:0));c.shadowColor='transparent';c.drawImage(im,-w/2,-h/2,w,h);if(nome)escrita(nome,0,h/2+42,32,TINTA,a,'center');c.restore()}
// íris de câmera: r é o raio da abertura
function iris(x,y,r,cor='#0E0A08'){c.save();c.translate(x,y);const n=9,R=1500;for(let k=0;k<n;k++){const a=k*2*PI/n+r*.0011;c.save();c.rotate(a);c.fillStyle=k%2?cor:'#15100C';c.beginPath();c.moveTo(r,-r*.42);c.lineTo(R,-R*.95);c.lineTo(R,R*.6);c.lineTo(r*.93,r*.42);c.closePath();c.fill();c.strokeStyle='rgba(216,170,100,.32)';c.lineWidth=2.5;c.beginPath();c.moveTo(r,-r*.42);c.lineTo(R,-R*.95);c.stroke();c.restore()}c.restore()}
