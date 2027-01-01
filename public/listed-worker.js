// Exports use the identical snapshot displayed in the browser. The worker
// never makes a new quote request or reads a portfolio. Optional account fees stay local.
import {csvBlob} from './base.js'
import {expandChain} from './listed-analysis.js'
import {listedRows} from './listed-export.js'

self.onmessage=({data})=>{
 const {pack,history,now,account}=data
 const rows=listedRows(expandChain(pack),history,now,account)
 self.postMessage(csvBlob(rows))
}
