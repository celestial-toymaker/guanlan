import {netStudy} from './net-study.js'
self.onmessage=({data})=>{
 try{self.postMessage(netStudy(...data))}
 catch(err){self.postMessage({error:err.message})}
}
