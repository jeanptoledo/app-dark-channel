// Personagens da história do Saci: só silhueta, sem rosto. (x,y) é o chão; s é a escala; a altura é ~440.
const GORRO='#A8301F',NOITE='#140D08';
// modo 'uma' = uma perna só; 'manco' = dois pés, um torto. pulo de 0 a 1.
// Aparecendo ou sumindo, o corpo é desenhado inteiro à parte e só depois fica transparente (senão os braços aparecem por cima).
const APARTE=document.createElement('canvas');APARTE.width=700;APARTE.height=900;
function saci(x,y,s,t,o={}){const a=o.a??1;if(a<=0)return;if(a>=1)return corpoSaci(x,y,s,t,o);
 const fora=c;c=APARTE.getContext('2d');c.clearRect(0,0,700,900);corpoSaci(350,820,s,t,{...o,a:1});c=fora;c.save();c.globalAlpha=a;c.drawImage(APARTE,x-350,y-820);c.restore()}
function corpoSaci(x,y,s,t,{modo='uma',pulo=0,vira=1,a=1,luz=OURO}={}){
 const alt=70*Math.sin(PI*pulo),amassa=pulo>0?1:1+.012*Math.sin(t*3),incl=.05*Math.sin(t*1.7)+(modo==='manco'?.09:0);
 c.save();c.globalAlpha=a*.45*(1-.5*pulo);c.fillStyle='#000';c.beginPath();c.ellipse(x,y+4,95*s*(1-.3*pulo),13*s,0,0,7);c.fill();c.restore();
 c.save();c.globalAlpha=a;c.translate(x,y-alt*s);c.scale(vira*s,s*amassa);c.lineCap='round';c.lineJoin='round';
 const desenha=(cor,ex)=>{c.fillStyle=cor;c.strokeStyle=cor;
  const perna=(p,w)=>{c.lineWidth=w+ex;c.beginPath();c.moveTo(...p[0]);c.quadraticCurveTo(...p[1],...p[2]);c.stroke();c.lineWidth=w*.8+ex;c.beginPath();c.moveTo(...p[2]);c.quadraticCurveTo(...p[3],...p[4]);c.stroke();c.lineWidth=17+ex;c.beginPath();c.moveTo(...p[4]);c.lineTo(...p[5]);c.stroke()};
  const d=pulo>0?26*Math.sin(PI*pulo):0;
  if(modo==='uma')perna([[2,-175],[14,-130],[13+d*.5,-96],[4-d*.3,-50],[-2-d,-14],[34-d,-9]],34);
  else{perna([[18,-175],[30,-130],[27,-96],[24,-50],[20,-14],[54,-9]],30);perna([[-14,-175],[-34,-138],[-36,-104],[-26,-62],[-46,-26],[-66,-4]],28)}
  c.save();c.translate(0,-180);c.rotate(incl);
  // calção e tronco
  c.beginPath();c.moveTo(-40-ex/2,-20);c.quadraticCurveTo(-52-ex/2,30,-42-ex/2,56+ex/2);c.lineTo(46+ex/2,56+ex/2);c.quadraticCurveTo(50+ex/2,24,36+ex/2,-20);c.closePath();c.fill();
  c.beginPath();c.moveTo(-37-ex/2,0);c.bezierCurveTo(-40-ex/2,-50,-60-ex/2,-90,-52-ex/2,-126-ex/2);c.quadraticCurveTo(-20,-146-ex/2,0,-150);c.quadraticCurveTo(24,-146-ex/2,54+ex/2,-126-ex/2);c.bezierCurveTo(60+ex/2,-90,38+ex/2,-50,36+ex/2,0);c.closePath();c.fill();
  // braços na cintura
  c.lineWidth=19+ex;c.beginPath();c.moveTo(-50,-116);c.quadraticCurveTo(-94,-92,-96,-62);c.quadraticCurveTo(-80,-28,-40,-20);c.stroke();
  c.beginPath();c.moveTo(51,-116);c.quadraticCurveTo(96,-92,98,-62);c.quadraticCurveTo(82,-28,40,-20);c.stroke();
  c.lineWidth=24+ex;c.beginPath();c.moveTo(1,-140);c.lineTo(3,-164);c.stroke();
  c.beginPath();c.ellipse(6,-196,36+ex/2,43+ex/2,.06,0,7);c.fill();c.restore()};
 c.save();c.shadowColor=luz;c.shadowBlur=26;desenha(luz,3);c.restore();desenha(NOITE,0);
 c.save();c.translate(0,-180);c.rotate(incl);gorro(6,-212,1,t);c.restore();c.restore()}
// gorro: (x,y) é o meio da barra
function gorro(x,y,s,t,r=0){c.save();c.translate(x,y);c.rotate(r);c.scale(s,s);c.lineJoin='round';const m=7*Math.sin(t*2.6);
 c.beginPath();c.moveTo(-43,6);c.bezierCurveTo(-52,-40,-30,-84,6,-88);c.bezierCurveTo(44,-92,74,-62+m*.4,88,-24+m);c.bezierCurveTo(70,-40+m*.5,52,-42,42,-28);c.quadraticCurveTo(44,-10,43,6);c.closePath();const g=c.createLinearGradient(-40,-90,60,10);g.addColorStop(0,'#D24A32');g.addColorStop(1,'#7C1E13');c.fillStyle=g;c.fill();c.strokeStyle='#4A1009';c.lineWidth=3;c.stroke();
 c.beginPath();c.moveTo(-46,-4);c.quadraticCurveTo(0,14,46,-4);c.lineTo(45,14);c.quadraticCurveTo(0,32,-45,14);c.closePath();c.fillStyle='#C23F29';c.fill();c.stroke();
 c.globalAlpha*=.5;c.strokeStyle='#F0A080';c.lineWidth=3;c.beginPath();c.moveTo(-30,-28);c.quadraticCurveTo(-22,-66,8,-74);c.stroke();c.restore()}
// redemoinho de poeira: base em (x,y), altura h, largura w no alto
function redemoinho(x,y,h,w,t,a,cor='#E8D2A2'){if(a<=0)return;c.save();c.lineCap='round';const [R,G,B]=hexa(cor);
 const cx=u=>x+w*.16*Math.sin(u*4-t*3.1)*u, lr=u=>w*(.07+.43*Math.pow(u,1.25));
 for(let k=0;k<26;k++){const u=k/25,X=cx(u),Y=y-u*h,l=lr(u);const g=c.createRadialGradient(X,Y,0,X,Y,l);g.addColorStop(0,`rgba(${R},${G},${B},${.13*a*(1-.8*u*u)})`);g.addColorStop(1,`rgba(${R},${G},${B},0)`);c.fillStyle=g;c.fillRect(X-l,Y-l,2*l,2*l)}
 for(let k=0;k<34;k++){const u=((k*.618+t*.13)%1),X=cx(u),Y=y-u*h,l=lr(u),i=t*(9-4*u)+k*2.4;c.globalAlpha=a*(.25+.5*((k*7)%5)/5)*Math.sin(PI*Math.min(1,u*1.05+.02));c.strokeStyle=k%4?cor:CLARO;c.lineWidth=2+(k%3)*1.8;c.beginPath();c.ellipse(X,Y,l,l*.24,.06*Math.sin(t+k),i,i+1.5+(k%4)*.5);c.stroke()}
 // folhas
 for(let k=0;k<12;k++){const u=((k*.37+t*.21)%1),l=lr(u)*1.12,i=t*(7-3*u)+k*1.9;c.globalAlpha=a*Math.sin(PI*u);c.save();c.translate(cx(u)+l*Math.cos(i),y-u*h+l*.24*Math.sin(i));c.rotate(i*2);c.fillStyle=k%3?'#7A5A2A':'#A8742E';c.beginPath();c.ellipse(0,0,11,4.5,0,0,7);c.fill();c.restore()}
 c.restore()}
// página do jornal (recriação), centrada em (0,0), 900 x 1160
function pagina(t,acende,linhas){const W=900,H=1160;c.save();c.shadowColor='rgba(0,0,0,.6)';c.shadowBlur=50;c.shadowOffsetY=20;c.fillStyle='#E7DCC1';c.fillRect(-W/2,-H/2,W,H);c.restore();
 c.save();c.translate(-W/2,-H/2);escrita('O Estado de S. Paulo',450,104,74,TINTA,1,'center');c.fillStyle=TINTA;c.fillRect(44,132,812,4);c.fillRect(44,142,812,1.6);escrita('1917',450,182,32,TINTA,.85,'center','DejaVu Serif','normal');c.fillRect(44,200,812,1.6);
 const col=(x,y,w,n,sem=0)=>{c.fillStyle=TINTA;for(let j=0;j<n;j++){let X=x,q=j*7+sem;while(X<x+w-6){const l=Math.min(x+w-X,14+((q*37)%46));c.globalAlpha=.42;c.fillRect(X,y+j*19,l,6);X+=l+8;q+=3}}c.globalAlpha=1};
 col(44,228,190,48,1);col(666,228,190,48,5);c.globalAlpha=.4;c.fillRect(249,222,1.6,900);c.fillRect(650,222,1.6,900);c.globalAlpha=1;
 linhas(acende);col(268,790,364,18,9);c.restore();
 escrita('recriação',-W/2+44,H/2-22,22,TINTA,.6,'left','DejaVu Serif','italic')}
