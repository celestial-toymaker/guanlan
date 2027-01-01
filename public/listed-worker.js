// Exports use the identical snapshot displayed in the browser. The worker
// never makes a new quote request or reads portfolio information.
import {csvBlob} from './base.js'
import {expandChain} from './listed-analysis.js'
import {listedRows} from './listed-export.js'

self.onmessage=({data})=>{
 const {pack,history,now}=data
 const rows=listedRows(expandChain(pack),history,now)
 self.postMessage(csvBlob(rows))
}
