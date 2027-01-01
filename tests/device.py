"""Run the actual two-year return matrix on any installed accelerator. No disk changes."""
from pathlib import Path
import sys,platform
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
from market import accel,lookup,epoch
from build import get,unpack
u=unpack(get('USD'))
dates=epoch(u['asOf'])-np.arange(104,-1,-1)*7
rows=[]
for x in u['assets']:
    buf=get('USD/'+x['symbol'])
    if buf is None:continue
    data=unpack(buf)
    curve=lookup(np.asarray(data['dates']),np.asarray(data['values']),dates,6)
    returns=curve[1:]/curve[:-1]-1
    if np.isfinite(returns).all():rows.append(returns)
inputs=np.asarray(rows)
print('Device test',platform.system(),platform.machine(),inputs.shape)
cpu,ref=accel(inputs,'cpu')
print(ref)
for mode in ('mps','cuda'):
    result,note=accel(inputs,mode)
    diff=np.max(np.abs(result-cpu))
    print(mode,note,'checked max error',diff)
    assert diff<1.1e-7
