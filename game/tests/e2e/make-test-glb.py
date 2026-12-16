# Minimal GLB: a box with an animation clip named "Run" (node rotation), for testing the model loader.
import json, struct, sys
pos=[]; idx=[]
v=[(-1,0,-1),(1,0,-1),(1,0,1),(-1,0,1),(-1,4,-1),(1,4,-1),(1,4,1),(-1,4,1)]
for p in v: pos+=p
faces=[(0,1,2),(0,2,3),(4,6,5),(4,7,6),(0,4,5),(0,5,1),(1,5,6),(1,6,2),(2,6,7),(2,7,3),(3,7,4),(3,4,0)]
for f in faces: idx+=f
times=[0.0,0.5,1.0]
rots=[0,0,0,1, 0,0.7071,0,0.7071, 0,0,0,1]
b=b''
b+=struct.pack('<%df'%len(pos),*pos); o1=len(b)
b+=struct.pack('<%dH'%len(idx),*idx)
while len(b)%4: b+=b'\0'
o2=len(b); b+=struct.pack('<3f',*times); o3=len(b); b+=struct.pack('<12f',*rots)
g={"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0,"name":"body"}],
"meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1,"material":0}]}],
"materials":[{"pbrMetallicRoughness":{"baseColorFactor":[0.6,0.1,0.1,1]}}],
"buffers":[{"byteLength":len(b)}],
"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":o1},{"buffer":0,"byteOffset":o1,"byteLength":len(idx)*2},{"buffer":0,"byteOffset":o2,"byteLength":12},{"buffer":0,"byteOffset":o3,"byteLength":48}],
"accessors":[{"bufferView":0,"componentType":5126,"count":8,"type":"VEC3","min":[-1,0,-1],"max":[1,4,1]},{"bufferView":1,"componentType":5123,"count":len(idx),"type":"SCALAR"},{"bufferView":2,"componentType":5126,"count":3,"type":"SCALAR","min":[0],"max":[1]},{"bufferView":3,"componentType":5126,"count":3,"type":"VEC4"}],
"animations":[{"name":"Run","channels":[{"sampler":0,"target":{"node":0,"path":"rotation"}}],"samplers":[{"input":2,"output":3}]}]}
j=json.dumps(g).encode()
while len(j)%4: j+=b' '
out=struct.pack('<III',0x46546C67,2,12+8+len(j)+8+len(b))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(b),0x004E4942)+b
open(sys.argv[1],'wb').write(out)
