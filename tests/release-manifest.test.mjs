import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonicalText,manifestsFromSource,mergeWorkflowSums} from '../scripts/build-release-manifest.mjs';

const source=JSON.parse(readFileSync(new URL('../catalog/release-source.json',import.meta.url),'utf8'));

test('O catálogo gera o site e o feed com as mesmas URLs da v0.29.0',()=>{
 const built=manifestsFromSource(source);
 const linux=built.downloads.files.find(file=>file.id==='linux');
 assert.equal(linux.filename,'LocalNeuron-Linux-x64.AppImage');
 assert.deepEqual(linux.alternatives.map(file=>file.filename),['LocalNeuron-Linux-x64.deb','LocalNeuron-Linux-x64.pkg.tar.gz']);
 const appImage=built.releases.files.find(file=>file.filename==='LocalNeuron-Linux-x64.AppImage');
 assert.equal(appImage.href,'https://github.com/Arthur06311/localneuron/releases/download/v0.29.0/LocalNeuron-Linux-x64.AppImage');
 assert.equal(appImage.available,false);
 assert.equal(appImage.sha256,linux.sha256);
 assert.equal(appImage.bytes,linux.bytes);
});

test('As somas do workflow entram no feed como rascunho, sem apagar o que já foi publicado',()=>{
 const dir=mkdtempSync(join(tmpdir(),'release-sums-'));
 try{
  const payload=Buffer.from('instalador');
  const digest=createHash('sha256').update(payload).digest('hex');
  const names=[
   'LocalNeuron-Linux-x64.AppImage','LocalNeuron-Linux-x64.deb','LocalNeuron-Linux-x64.pkg.tar.gz',
   'LocalNeuron-Windows-x64-Setup.exe','LocalNeuron-macOS-arm64.dmg','LocalNeuron-macOS-arm64.zip',
  ];
  const lines=names.map(filename=>{writeFileSync(join(dir,filename),payload);return `${digest}  ${filename}`;});
  writeFileSync(join(dir,'SHA256SUMS.txt'),`${lines.join('\n')}\n`);
  const kept={...source,files:[...source.files,{id:'windows',arch:'x64',filename:'LocalNeuron-Windows-x64.zip',bytes:314979101,sha256:'f2da0d8dd191c9276e0ea93f23b2358d7531316668ba88d0c59c76cc54204a5a',available:true,version:'0.26.0',releaseTag:'v0.26.0'}]};
  const merged=mergeWorkflowSums(kept,{sums:join(dir,'SHA256SUMS.txt'),tag:'v0.28.0',version:'0.28.0',notes:'Notas 0.28'});
  const feed=manifestsFromSource(merged).releases;
  for(const filename of names){
   const item=feed.files.find(file=>file.filename===filename);
   assert.equal(item.available,false,filename);
   assert.equal(item.releaseTag,'v0.28.0');
   assert.equal(item.bytes,payload.length);
  }
  assert.equal(feed.files.find(file=>file.filename==='LocalNeuron-Windows-x64.zip').available,true);
  assert.throws(()=>mergeWorkflowSums(source,{sums:join(dir,'SHA256SUMS.txt'),tag:'v0.27.0-linux.3',version:'0.28.0',notes:'x'}),/não bate/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('A conferência do catálogo ignora CRLF do checkout no Windows',()=>{
 const lf='{\n  "version": "0.27.0"\n}\n';
 assert.equal(canonicalText(lf.replace(/\n/g,'\r\n')),lf);
 assert.equal(canonicalText(lf),lf);
});

test('O catálogo da 0.29.0 aponta os instaladores do workflow e ainda não os oferece',()=>{
 const check=spawnSync(process.execPath,['scripts/build-release-manifest.mjs','--check'],{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8'});
 assert.equal(check.status,0,check.stderr);
 const manifest=JSON.parse(readFileSync(new URL('../catalog/releases.json',import.meta.url),'utf8'));
 const downloads=JSON.parse(readFileSync(new URL('../catalog/downloads.json',import.meta.url),'utf8'));
 assert.equal(manifest.version,'0.29.0');
 assert.equal(manifest.version,downloads.version);
 const names=['LocalNeuron-macOS-arm64.dmg','LocalNeuron-macOS-arm64.zip','LocalNeuron-Windows-x64-Setup.exe','LocalNeuron-Linux-x64.AppImage','LocalNeuron-Linux-x64.deb','LocalNeuron-Linux-x64.pkg.tar.gz'];
 assert.deepEqual(manifest.files.map(item=>item.filename),names);
 const feed=new Map(manifest.files.map(item=>[item.filename,item]));
 for(const item of downloads.files){
  const published=feed.get(item.filename);
  assert.ok(published,item.filename);
  assert.equal(published.sha256,item.sha256);assert.equal(published.bytes,item.bytes);assert.equal(published.href,item.href);assert.equal(published.releaseTag,item.releaseTag);
  for(const alternative of item.alternatives??[]){const extra=feed.get(alternative.filename);assert.ok(extra);assert.equal(extra.sha256,alternative.sha256);assert.equal(extra.href,alternative.href);}
 }
 for(const item of manifest.files){assert.equal(item.available,false);assert.match(item.sha256,/^[a-f0-9]{64}$/);assert(item.bytes>1000000&&item.bytes<2*1024**3);assert.equal(item.href,`https://github.com/Arthur06311/localneuron/releases/download/v0.29.0/${item.filename}`);}
});

test('O catálogo de downloads usa o instalador publicado de cada plataforma',()=>{
 const data=JSON.parse(readFileSync(new URL('../catalog/downloads.json',import.meta.url),'utf8'));
 assert.deepEqual(data.files.map(f=>f.id),['mac','windows','linux']);
 for(const f of data.files){assert.equal(f.releaseTag,'v0.29.0');assert.equal(f.available,false);assert.equal(f.href,`https://github.com/Arthur06311/localneuron/releases/download/v0.29.0/${f.filename}`);}
 assert.equal(data.files.find(f=>f.id==='mac').filename,'LocalNeuron-macOS-arm64.dmg');
 assert.equal(data.files.find(f=>f.id==='windows').filename,'LocalNeuron-Windows-x64-Setup.exe');
 const linux=data.files.find(f=>f.id==='linux');assert.equal(linux.filename,'LocalNeuron-Linux-x64.AppImage');assert.deepEqual(linux.alternatives.map(item=>item.filename),['LocalNeuron-Linux-x64.deb','LocalNeuron-Linux-x64.pkg.tar.gz']);
});
