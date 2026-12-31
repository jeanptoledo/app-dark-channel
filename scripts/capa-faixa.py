"""Faixa dourada com o tema embaixo do título de uma capa pronta (regra do Jean, 31/12/2026).
uso: capa-faixa.py CAPA.jpg "TEMA EM MAIÚSCULAS" SAIDA.jpg"""
import sys,os
import numpy as np
from PIL import Image,ImageDraw,ImageFont
F=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../marca/fontes/Anton-Regular.ttf')
def faixa(ent,t,sai):
    im=Image.open(ent).convert('RGB');a=np.asarray(im).astype(int);r=a[60:690,700:1235]
    ys=np.where((abs(r-np.array([224,184,74])).sum(2)<70).sum(1)>25)[0];fim=60+ys.max()+8
    s=52;f=ImageFont.truetype(F,s);d=ImageDraw.Draw(im)
    while d.textlength(t,font=f)>610:s-=1;f=ImageFont.truetype(F,s)
    w=d.textlength(t,font=f);h=s+24;y=min(fim+20,700-h);x1=1232 if y+h<=642 else 1120;x0=x1-w-40
    d.rectangle((x0,y,x1,y+h),fill=(224,184,74),outline=(0,0,0),width=4);d.text((x0+20,y+h/2),t,font=f,fill=(12,14,14),anchor='lm');im.save(sai,quality=93);print(sai,y,s)
if __name__=='__main__':faixa(*sys.argv[1:4])
