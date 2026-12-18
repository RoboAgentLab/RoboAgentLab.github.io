"""Preserve printed instructions, labels and object art from the source scene."""
import hashlib
from pathlib import Path
import numpy as np

def printed(folder, meshes, dest):
    base = {}
    def prepare(m,i,g):
        # MuJoCo's procedural desk and stone materials store their color in
        # the generated albedo, even when the material RGBA is pure white.
        mid = m.geom_matid[i]
        tex = m.mat_texid[mid,1] if mid >= 0 else -1
        if tex >= 0 and m.tex_pathadr[tex] < 0:
            if tex not in base:
                start = int(m.tex_adr[tex])
                n = int(m.tex_height[tex]) * int(m.tex_width[tex])
                channels = int(m.tex_nchannel[tex])
                colors = m.tex_data[start:start+n*channels].reshape(n,channels)
                base[tex] = colors[:,:3].mean(axis=0)/255
            g['color'][:3] = np.round(g['color'][:3]*base[tex],4)
        if g['type']==6 and g['name']=='kingston_label':
            image=(folder/'assets/ram-label.png').read_bytes()
            dest.mkdir(exist_ok=True,parents=True)
            file=hashlib.sha256(image).hexdigest()[:20]+'.png'
            (dest/file).write_bytes(image)
            g['texture']=file
        if g['type']!=7:
            return False
        mid,a=m.geom_matid[i],m.geom_dataid[i]
        if mid<0 or a<0 or m.mesh_texcoordnum[a]<=0:
            return False
        tex=m.mat_texid[mid,1]
        if tex<0 or m.tex_pathadr[tex]<0:
            return False
        source=Path(m.paths[m.tex_pathadr[tex]:].split(b'\0')[0].decode())
        if source.suffix.lower()!='.png':
            return False
        files=list(folder.rglob(source.name))
        if len(files)!=1:
            return False
        image=files[0].read_bytes()
        if not image.startswith(b'\x89PNG') or len(image)>4_000_000:
            return False
        start,n=int(m.mesh_faceadr[a]),int(m.mesh_facenum[a])
        if n>25000:
            return False
        refs=m.mesh_facetexcoord[start:start+n].reshape(-1)
        if np.min(refs)<0:
            return False
        faces=m.mesh_face[start:start+n].reshape(-1)
        points=m.mesh_vert[m.mesh_vertadr[a]+faces]
        uv=m.mesh_texcoord[m.mesh_texcoordadr[a]+refs]
        joined=np.rint(np.column_stack((points,uv))*1e5).astype(np.int32)
        verts,indices=np.unique(joined,axis=0,return_inverse=True)
        tag=hashlib.sha256(joined.tobytes()).hexdigest()[:16]
        meshes[tag]=dict(p=verts[:,:3].ravel(),t=indices.ravel(),uv=verts[:,3:].ravel()/1e5)
        file=hashlib.sha256(image).hexdigest()[:20]+'.png'
        dest.mkdir(exist_ok=True,parents=True)
        (dest/file).write_bytes(image)
        g.update(mesh=tag,texture=file)
        return True
    return prepare
