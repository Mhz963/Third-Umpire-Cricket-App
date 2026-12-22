// Triangle counts per mesh for the GLBs given on the command line.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
await MeshoptDecoder.ready;
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  let total = 0; const rows = [];
  for (const m of doc.getRoot().listMeshes()) {
    let n = 0;
    for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
    total += n; rows.push(`${m.getName()}:${n}`);
  }
  console.log(f.split(/[\\/]/).pop(), total, rows.join(' '));
}
