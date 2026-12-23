import sys, numpy as np
from PIL import Image, ImageFilter
im=Image.open(sys.argv[1]).convert("RGB"); k=float(sys.argv[3]); a=np.asarray(im,float)/255
hot=np.clip((a.max(2,keepdims=True)-.72)/.28,0,1)**1.5*a
h=Image.fromarray((hot*255).astype("uint8"))
g=sum(np.asarray(h.filter(ImageFilter.GaussianBlur(im.width*s)),float)/255*w for s,w in((.003,1),(.012,.8),(.04,.6)))
Image.fromarray(((1-(1-a)*(1-np.clip(g*k,0,1)))*255).astype("uint8")).save(sys.argv[2])
