// Mapa de campo: Mato Grosso, estados vizinhos e rios. mapaBase(cx,cy,esc) devolve a função que põe (lon,lat) na tela.
function mapaBase(cx,cy,esc,brasil=0){const k=Math.cos(13*Math.PI/180),q=(o,a)=>[960+(o-cx)*esc*k,560+(cy-a)*esc];
 c.save();const g=c.createLinearGradient(0,0,0,A);g.addColorStop(0,'#D9C79C');g.addColorStop(1,'#C2AB79');c.fillStyle=g;c.fillRect(0,0,L,A);
 const anel=(r)=>{c.beginPath();r.forEach((p,i)=>{const [x,y]=q(p[0],p[1]);i?c.lineTo(x,y):c.moveTo(x,y)})};c.lineJoin='round';
 for(const s in ESTADOS)for(const r of ESTADOS[s]){anel(r);c.closePath();c.fillStyle=s==='MT'?'rgba(146,150,86,.62)':'rgba(190,168,116,.55)';c.fill();c.strokeStyle='rgba(84,58,30,.55)';c.lineWidth=2;c.stroke()}
 for(const r of ESTADOS.MT){anel(r);c.closePath();c.strokeStyle='#5A3A1C';c.lineWidth=5;c.stroke()}
 c.strokeStyle='rgba(62,98,112,.75)';c.lineWidth=Math.max(2,esc/26);for(const r of RIOS){anel(r);c.stroke()}
 if(brasil){anel(BRASIL);c.strokeStyle='#4A2F16';c.lineWidth=5;c.stroke()}c.restore();return q}
function ponto(x,y,g,cor='#A93224',r=16){if(g<=0)return;c.save();c.globalAlpha=Math.min(1,g);c.fillStyle=cor;c.strokeStyle='#FFF3D6';c.lineWidth=5;c.beginPath();c.arc(x,y,r*(1.6-.6*g),0,7);c.fill();c.stroke();c.restore()}
function nomeMapa(txt,x,y,tam,g,cor='#3A2412'){if(g<=0)return;c.save();c.globalAlpha=Math.min(1,g);c.font=`bold ${tam}px "DejaVu Serif"`;c.textBaseline='middle';c.lineWidth=10;c.lineJoin='round';c.strokeStyle='rgba(232,216,176,.92)';c.strokeText(txt,x,y);c.fillStyle=cor;c.fillText(txt,x,y);c.restore()}
