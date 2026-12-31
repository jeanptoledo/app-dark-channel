// Peças do Aleijadinho: várias fotos numa cena só, livro de contas e retrato na moldura. Usar depois de pintura.js.
// fotos: [{img,de,para,ini}] com ini em fração da cena; a troca é um corte com luz. Reaproveita textos e efeitos de pintura().
function fotos({lista,linhas=[],capitulo=0,credo='',baixo=0,efeitos=()=>{}}){const m={};lista.forEach((f,k)=>m['f'+k]=f.img);const I=imagens(m),S=window.SEGUNDOS||8;
 window.quadro=t=>{inicio();let k=lista.length-1;while(k>0&&t/S<lista[k].ini)k--;const f=lista[k],a=(f.ini||0)*S,b=k+1<lista.length?lista[k+1].ini*S:S,u=(t-a)/(b-a),s=.35*suave(0,1,u)+.65*u;
  const x=lig(f.de[0],f.para[0],s),y=lig(f.de[1],f.para[1],s),z=lig(f.de[2],f.para[2],s)*1.25;c.save();c.translate(960,540);c.scale(z,z);const w=960/z,h=540/z;c.translate(-Math.max(w+4,Math.min(1532-w,x)),-Math.max(h+4,Math.min(860-h,y)));c.imageSmoothingQuality='high';c.drawImage(I['f'+k],0,0);c.restore();
  if(k)tinge('#FFE9C0',.55*(1-ss(0,.35,t-a)),'screen');efeitos(t,S);
  const v=t-capitulo;c.save();const g=c.createLinearGradient(0,0,0,460);g.addColorStop(0,`rgba(16,10,6,${linhas.length&&!baixo?.86:.3})`);g.addColorStop(1,'rgba(16,10,6,0)');c.fillStyle=g;c.fillRect(0,0,L,460);const q=c.createLinearGradient(0,800,0,1080);q.addColorStop(0,'rgba(16,10,6,0)');q.addColorStop(1,'rgba(16,10,6,.6)');c.fillStyle=q;c.fillRect(0,800,L,280);c.shadowColor='rgba(8,5,3,.95)';c.shadowBlur=16;
  linhas.forEach(([txt,p,tam=48],k)=>{const T=p*(S-capitulo);escrita(txt,84+(k?4:0),k?238+(k-1)*62:162,k?tam:tam==48?70:tam,k?'#FFD98A':CLARO,ss(T,T+.45,v))});c.restore();
  poeira(t,'#FFE9B8',18,.26);const cr=Array.isArray(credo)?credo[k]:credo;credito(t,cr,ss(.3,.8,v));vinheta();c.fillStyle=`rgba(10,6,4,${Math.max(1-ss(0,.25,t),ss(S-.2,S,t))})`;c.fillRect(0,0,L,A)}}
// linha do livro de despesas que se escreve sozinha; g de 0 a 1
function despesa(txt,x,y,tam,g){tinta(txt,x,y,tam,g,'#3A2412')}
// o retrato na parede: câmera no quadro inteiro da pintura (1280 x 1612), sem mexer na pessoa
function quadroRetrato(img,X,Y,z){c.save();c.fillStyle='#140C07';c.fillRect(0,0,L,A);c.translate(1290,540);c.scale(z,z);c.translate(-X,-Y);c.imageSmoothingQuality='high';c.drawImage(img,0,0);c.restore();painel('#140C07',1000)}
