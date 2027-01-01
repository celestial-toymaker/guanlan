import {jointSearch} from './joint.js'
self.onmessage=({data:{profile,market,prepared,details}})=>{
 try{self.postMessage({result:jointSearch(profile,market,prepared,details)})}
 catch(error){self.postMessage({error:String(error.message)})}
}
