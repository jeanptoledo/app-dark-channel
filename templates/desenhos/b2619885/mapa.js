// Mapa da América do Sul com zoom: proj(lon,lat) dá o ponto na tela para a câmera V={x,y,z} (z = pixels por grau).
let V={x:-58,y:-14,z:26};const P=([x,y])=>[960+(x-V.x)*V.z,540-(y-V.y)*V.z];
function linha(p){c.beginPath();p.forEach((q,i)=>{const [X,Y]=P(q);i?c.lineTo(X,Y):c.moveTo(X,Y)})}
function terra(o={}){const {mar='#8FA8A2',chao='#E4D6B4',br='#EFE3C4',borda='#8A6A48',agua='#6F98A0',rios=1}=o;c.fillStyle=mar;c.fillRect(0,0,L,A);hach(0,A,TINTA,.045,17);c.lineJoin='round';
 for(const n in PAISES)for(const p of PAISES[n]){linha(p);c.closePath();c.fillStyle=n=='Brazil'?br:chao;c.fill();c.strokeStyle=borda;c.lineWidth=2.4;c.globalAlpha=.75;c.stroke();c.globalAlpha=1}
 if(rios>0){c.save();c.globalAlpha=rios;c.strokeStyle=agua;c.lineCap='round';c.lineWidth=Math.max(2.5,Math.min(9,V.z*.055));for(const p of RIOS){linha(p);c.stroke()}c.restore()}}
// rastro que avança: g de 0 a 1
function rastro(p,g,cor,w,al=1,traco){if(g<=0||al<=0)return;const n=(p.length-1)*g,m=Math.floor(n),q=p.slice(0,m+1),f=n-m;if(m<p.length-1)q.push([lig(p[m][0],p[m+1][0],f),lig(p[m][1],p[m+1][1],f)]);c.save();c.globalAlpha=al;c.lineCap='round';c.lineJoin='round';linha(q);c.strokeStyle='rgba(20,12,6,.45)';c.lineWidth=w+7;if(traco)c.setLineDash(traco);c.stroke();c.strokeStyle=cor;c.lineWidth=w;c.stroke();c.restore();return P(q.at(-1))}
function marco(q,txt,a,o={}){if(a<=0)return;const [X,Y]=P(q),{dx=26,dy=12,al='left',tam=44,cor=TINTA,p=SANGUE}=o;brilho(X,Y,70,BRASA,.6*a);c.save();c.globalAlpha=a;c.fillStyle=p;c.beginPath();c.arc(X,Y,11,0,7);c.fill();c.strokeStyle=CLARO;c.lineWidth=4;c.stroke();c.restore();if(txt)rotulo(txt,X+dx,Y+dy,tam,a,al,cor)}
function rotulo(txt,x,y,tam,a,al='left',cor=TINTA,peso='bold'){if(a<=0)return;c.save();c.globalAlpha=a;c.font=`${peso} ${tam}px "DejaVu Serif"`;c.textAlign=al;c.lineJoin='round';c.strokeStyle=hexa(cor).reduce((a,b)=>a+b)<330?'rgba(243,235,214,.9)':'rgba(20,12,6,.75)';c.lineWidth=tam*.2;c.strokeText(txt,x,y);c.fillStyle=cor;c.fillText(txt,x,y);c.restore()}
const voa=(a,b,k)=>({x:lig(a.x,b.x,k),y:lig(a.y,b.y,k),z:Math.exp(lig(Math.log(a.z),Math.log(b.z),k))});
