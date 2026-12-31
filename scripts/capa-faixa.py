"""Faixa dourada com o tema embaixo do título, na margem direita dele (regra do Jean, 31/12/2026).
uso: capa-faixa.py CAPA.jpg "TEMA EM MAIÚSCULAS" SAIDA.jpg
A capa vem de montarCapa com faixa: true, que já sobe o título para a faixa não ficar embaixo do tempo do vídeo."""
import sys,os
import numpy as np
from PIL import Image,ImageDraw,ImageFont
F=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../marca/fontes/Anton-Regular.ttf')
def faixa(ent,t,sai):
    im=Image.open(ent).convert('RGB');a=np.asarray(im).astype(int)
    m=abs(a-np.array([224,184,74])).sum(2)<75;m[:30]=0;m[690:]=0;m[:,:800]=0;m[:,1240:]=0
    ys=np.where(m.sum(1)>8)[0];xs=np.where(m[ys.min():ys.max()+1].sum(0)>8)[0];fim=ys.max()+7
    s=48;f=ImageFont.truetype(F,s);h=s+18;d=ImageDraw.Draw(im)
    while d.textlength(t,font=f)>610:s-=1;f=ImageFont.truetype(F,s)
    w=d.textlength(t,font=f);y=fim+10;x1=max(xs.max()+4,1230);x0=x1-w-40
    d.rectangle((x0,y,x1,y+h),fill=(224,184,74),outline=(0,0,0),width=4);d.text((x0+20,y+h/2),t,font=f,fill=(12,14,14),anchor='lm');im.save(sai,quality=93);print(sai,'direita',x1,'base',y+h)
    if y+h>632:print('ATENÇÃO: a faixa ficou baixa; monte a capa com faixa: true')
if __name__=='__main__':faixa(*sys.argv[1:4])
