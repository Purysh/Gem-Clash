// node frontend/scripts/render-melon.cjs 24  (P env = JSON params, see MELON_PARAMS in melon3d-sheet.py) -> /home/user/gen/melon/NN.png
// procedural 3D watermelon after the owner's reference art; then: python3 frontend/scripts/melon3d-sheet.py /home/user/gen/melon frontend/scripts/fruit-src/gem_3.png frontend/public/fruits/melon3d.png
const fs = require("fs"), path = require("path"), http = require("http");
const { chromium } = require("playwright");
const out = process.env.OUT || "/home/user/gen/melon", S = 512, threeRoot = path.join(__dirname, "..", "node_modules", "three");
const P = JSON.parse(process.env.P || "{}");
const PAGE = `<!doctype html><html><body style="margin:0;background:transparent">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const P=${JSON.stringify(P)};
const S=${S};
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
renderer.setSize(S,S);renderer.setClearColor(0,0);renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=P.tm===0?THREE.NoToneMapping:THREE.NeutralToneMapping;renderer.toneMappingExposure=P.exp??1.0;
document.body.appendChild(renderer.domElement);
const env=new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(),0.04).texture;
// rind texture: equirect, u around, v top->bottom
const W=2048,H=1024,cv=document.createElement("canvas");cv.width=W;cv.height=H;const cx=cv.getContext("2d");
const img=cx.createImageData(W,H),d=img.data,N=P.n??9,bump=new Float32Array(W*H);
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
const LC=P.lc??[122,206,28],LE=P.le??[52,140,8],DC=[8,72,12],DE=[2,40,6],POLE=[14,72,12];
for(let y=0;y<H;y++){const v=y/H;for(let x=0;x<W;x++){const u=x/W;
  const wave=(P.wa??0.07)*Math.sin(v*Math.PI*2*(P.wf??6.5)+u*N*Math.PI*2*0.0)+(P.w2??0.02)*Math.sin(v*Math.PI*2*17);
  const f=((u*N+wave)%1+1)%1; const df=P.df??0.48; let c,b;
  if(f<df){const t=Math.abs(f/df-0.5)*2;c=mix(DC,DE,t**2);b=0;}
  else{const t=Math.abs((f-df)/(1-df)-0.5)*2;c=mix(LC,LE,t**(P.lx??1.6));b=1-t*t*0.4;}
  const pole=Math.max(0,1-Math.min(v,1-v)/0.1);c=mix(c,POLE,pole*0.85);
  const n=(Math.random()-0.5)*8;const i=(y*W+x)*4;d[i]=c[0]+n;d[i+1]=c[1]+n;d[i+2]=c[2]+n*0.5;d[i+3]=255;bump[y*W+x]=b;}}
cx.putImageData(img,0,0);
const map=new THREE.CanvasTexture(cv);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
const bc=document.createElement("canvas");bc.width=W;bc.height=H;const bx=bc.getContext("2d"),bi=bx.createImageData(W,H);
for(let k=0;k<W*H;k++){const q=bump[k]*255;bi.data[k*4]=bi.data[k*4+1]=bi.data[k*4+2]=q;bi.data[k*4+3]=255;}bx.putImageData(bi,0,0);bx.filter="blur(6px)";bx.drawImage(bc,0,0);
const bmap=new THREE.CanvasTexture(bc);
const geo=new THREE.SphereGeometry(1,160,120);const pos=geo.attributes.position;
for(let i=0;i<pos.count;i++){const y=pos.getY(i),a=Math.acos(Math.min(1,y));if(a<0.4){const k=(1-a/0.4)**2*0.07;pos.setY(i,y-k);}}
geo.computeVertexNormals();geo.scale(1,P.sy??0.96,1);
const rind=new THREE.MeshPhysicalMaterial({map,bumpMap:bmap,bumpScale:P.bs??0.6,roughness:P.r??0.3,clearcoat:P.cc??0.5,clearcoatRoughness:P.cr??0.12,envMapIntensity:P.env??0.9,specularIntensity:1});
const melon=new THREE.Mesh(geo,rind);
const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(0,0.82,0),new THREE.Vector3(0.01,1.0,0),new THREE.Vector3(0.06,1.13,0),new THREE.Vector3(0.18,1.2,0),new THREE.Vector3(0.32,1.17,0)]);
const stemGeo=new THREE.TubeGeometry(curve,40,0.085,16,false);
const r=stemGeo.attributes.position;// taper towards the tip
const stemMat=new THREE.MeshPhysicalMaterial({color:P.stem??0xb86e18,roughness:0.5,clearcoat:0.6,clearcoatRoughness:0.3});
const stem=new THREE.Mesh(stemGeo,stemMat);
const cap=new THREE.Mesh(new THREE.SphereGeometry(0.075,16,12),stemMat);cap.position.copy(curve.getPoint(1));
const base=new THREE.Mesh(new THREE.CylinderGeometry(0.11,0.17,0.07,24),new THREE.MeshPhysicalMaterial({color:0x8a5212,roughness:0.5}));base.position.y=0.86;
const g=new THREE.Group();g.add(melon,stem,cap,base);
const scene=new THREE.Scene();scene.environment=P.noenv?null:env;scene.add(g);
const cam=new THREE.PerspectiveCamera(22,1,0.1,100);cam.position.set(0,P.cy??1.3,7.2);cam.lookAt(0,P.ly??0.12,0);
const key=new THREE.DirectionalLight(0xffffff,P.key??2.6);key.position.set(...(P.kp??[-3,4,4]));
const fill=new THREE.DirectionalLight(0xfff4d0,0.6);fill.position.set(3,0,4);
const rim=new THREE.DirectionalLight(0x7fffd8,P.rim??2.2);rim.position.set(2.5,-1,-3);
const rim2=new THREE.DirectionalLight(0x7fffd8,(P.rim2??0));rim2.position.set(-2.5,-1.5,-3);
scene.add(key,fill,rim,rim2,new THREE.HemisphereLight(0xffffff,0x203020,P.hemi??0.4));
window.render=(rotY)=>{g.rotation.y=rotY;renderer.render(scene,cam);return renderer.domElement.toDataURL("image/png");};
window.ready=true;
</script></body></html>`;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split("?")[0]);
  if (u === "/") return res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  const file = u.startsWith("/three/") ? path.join(threeRoot, u.slice(7)) : null;
  if (!file || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/javascript" }); fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: S, height: S } });
  p.on("pageerror", (e) => console.error("page:", e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
  const n = +(process.argv[2] || 1);
  for (let k = 0; k < n; k++) {
    const d = await p.evaluate((r) => window.render(r), (k / n) * Math.PI * 2 + (P.rot0 ?? 0.3));
    fs.writeFileSync(path.join(out, `${String(k).padStart(2, "0")}.png`), Buffer.from(d.split(",")[1], "base64"));
  }
  await b.close(); server.close();
})();
