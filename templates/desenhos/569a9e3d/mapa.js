// Mapa de campo do sul da América: países e rios. mapaBase(cx,cy,esc) devolve a função que põe (lon,lat) na tela.
function mapaBase(cx,cy,esc,g=0){const k=Math.cos(24*Math.PI/180),q=(o,a)=>[960+(o-cx)*esc*k,560+(cy-a)*esc];
 c.save();c.fillStyle='#8FA6A3';c.fillRect(0,0,L,A);const anel=r=>{c.beginPath();r.forEach((p,i)=>{const [x,y]=q(p[0],p[1]);i?c.lineTo(x,y):c.moveTo(x,y)})};c.lineJoin='round';
 for(const s in PAISES)for(const r of PAISES[s]){anel(r);c.closePath();c.fillStyle='#CDB886';c.fill();if(s==='Paraguay'){c.fillStyle='rgba(169,50,36,.34)';c.fill()}else if(g>0&&['Brazil','Argentina','Uruguay'].includes(s)){c.fillStyle=`rgba(70,96,60,${.42*g})`;c.fill()}c.strokeStyle='rgba(84,58,30,.7)';c.lineWidth=4;c.stroke()}
 for(const r of PAISES.Paraguay){anel(r);c.closePath();c.strokeStyle='#7A2418';c.lineWidth=7;c.stroke()}
 c.strokeStyle='rgba(62,98,112,.7)';c.lineWidth=Math.max(2,esc/28);for(const r of RIOS){anel(r);c.stroke()}c.restore();return q}
function ponto(x,y,g,cor='#A93224',r=16){if(g<=0)return;c.save();c.globalAlpha=Math.min(1,g);c.fillStyle=cor;c.strokeStyle='#FFF3D6';c.lineWidth=5;c.beginPath();c.arc(x,y,r*(1.6-.6*g),0,7);c.fill();c.stroke();c.restore()}
function nomeMapa(txt,x,y,tam,g,cor='#3A2412'){if(g<=0)return;c.save();c.globalAlpha=Math.min(1,g);c.font=`bold ${tam}px "DejaVu Serif"`;c.textAlign='center';c.textBaseline='middle';c.lineWidth=10;c.lineJoin='round';c.strokeStyle='rgba(232,216,176,.92)';c.strokeText(txt,x,y);c.fillStyle=cor;c.fillText(txt,x,y);c.restore()}
