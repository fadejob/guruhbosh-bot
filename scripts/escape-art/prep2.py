import sys,numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
A,PH=sys.argv[1],sys.argv[2];rng=np.random.default_rng(8)
Image.open(A+'/chart.png').convert('RGB').crop((150,150,1850,1810)).resize((1100,1450)).save(A+'/chart-sq.png')
im=np.asarray(Image.open(PH+'/dawn-src.png').convert('RGB')).astype(float) if 0 else None
