// Trecho de filmagem real dentro de uma cena. Os quadros são gerados por scripts/preparar-filme.sh e ficam na pasta do vídeo
// como <nome>-001.webp... Usar depois de pintura.js (que tem brilho, credito e escrita). Tudo depende só de t.
// filme({nome,quadros,fps,ini,linhas,credo,antigo,zoom}): ini = segundo da cena em que o trecho começa; depois do último quadro a imagem fica parada.
function filme({nome,quadros,fps=15,ini=0,linhas=[],credo='',antigo=0,zoom=[1,1.05],capitulo=0,baixo=0}){const m={};for(let k=1;k<=quadros;k++)m['q'+k]=`${nome}-${String(k).padStart(3,'0')}.webp`;
 const I=imagens(m),S=window.SEGUNDOS||6;
 window.quadro=t=>{c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.fillStyle='#0B0705';c.fillRect(0,0,L,A);
  const n=Math.max(1,Math.min(quadros,1+Math.floor(Math.max(0,t-ini)*fps))),im=I['q'+n],e=Math.max(L/im.width,A/im.height)*lig(zoom[0],zoom[1],t/S),tr=antigo?1.6*Math.sin(Math.floor(t*fps)*12.9):0;
  c.imageSmoothingQuality='high';c.drawImage(im,960-im.width*e/2,540-im.height*e/2+tr,im.width*e,im.height*e);
  if(antigo)escurece(.05+.05*Math.abs(Math.sin(Math.floor(t*fps)*7.3)));
  const v=t-capitulo,g=c.createLinearGradient(0,0,0,360);g.addColorStop(0,`rgba(16,10,6,${linhas.length&&!baixo?.75:.3})`);g.addColorStop(1,'rgba(16,10,6,0)');c.fillStyle=g;c.fillRect(0,0,L,360);
  if(baixo){const b=c.createLinearGradient(0,600,0,880);b.addColorStop(0,'rgba(16,10,6,0)');b.addColorStop(1,'rgba(16,10,6,.85)');c.fillStyle=b;c.fillRect(0,600,L,480)}
  c.save();c.shadowColor='rgba(8,5,3,.95)';c.shadowBlur=16;linhas.forEach(([txt,q,tam=48],k)=>{const T=q*(S-capitulo);escrita(txt,84+(k?4:0),(baixo?610:0)+(k?238+(k-1)*62:162),k?tam:tam==48?70:tam,k?'#FFD98A':CLARO,ss(T,T+.45,v))});c.restore();
  credito(t,credo,ss(.3,.8,v));vinheta();c.fillStyle=`rgba(10,6,4,${Math.max(1-ss(0,.25,t),ss(S-.2,S,t))})`;c.fillRect(0,0,L,A)}}
