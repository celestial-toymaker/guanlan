import {optionRows} from './public/option-analysis.js'
import {readFileSync,writeFileSync} from 'node:fs'
const json=name=>JSON.parse(readFileSync(new URL('./store/'+name+'.json',import.meta.url),'utf8'))
const books=json('options'),index=json('delivery')
const table=optionRows(books,index)
if(table.some(row=>row.length!==table[0].length))throw Error('CSV length mismatch')
const csv=table.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
writeFileSync(new URL('./期权收益试算.csv',import.meta.url),'\uFEFF'+csv+'\r\n')
console.log(table.length-1,'option scenarios')

import {openSync,writeSync,closeSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import {listedRows,listedHeader} from './public/listed-export.js'
import {expandChain,spotHistory} from './public/listed-analysis.js'

// One symbol at a time keeps memory bounded on a laptop. The portable CSV
// covers every short comparison list. Individual pages can export all strikes.
if(process.argv[2]){
 const work=process.argv[2],now=Date.now()
 const fd=openSync(join(work,'listed.csv'),'w')
 const writeRows=rows=>{
  if(rows.some(r=>r.length!==listedHeader.length))throw Error('Listed CSV length mismatch')
  writeSync(fd,rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n')
 }
 try{
  writeSync(fd,'\ufeff')
  writeRows([listedHeader])
  let count=0
  for(const line of readFileSync(join(work,'history.jsonl'),'utf8').split('\n')){
   if(!line)continue
   const [sym,data]=JSON.parse(line)
   const pack=JSON.parse(gunzipSync(readFileSync(join(work,'listed',sym+'.json.gz'))))
   if(pack.meta.imported||pack.meta.asset!==sym)throw Error('Unexpected quote origin')
   const list=expandChain(pack).filter(q=>q.featured!==false)
   const rows=listedRows(list,spotHistory(sym,data),now).slice(1)
   if(rows.length!==list.length*3)throw Error('Listed option export count mismatch')
   writeRows(rows)
   count+=rows.length
  }
  console.log(count,'listed option scenarios at comparison strikes')
 }finally{closeSync(fd)}
}
