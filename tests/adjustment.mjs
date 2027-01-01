// Every movement caption uses the immediately preceding slider state.
import assert from 'node:assert/strict'
import {boardTrial,changeSlider} from '../public/pricing.js'
globalThis.ResizeObserver=class{}
const {movement}=await import('../public/machine.js')
const example={D:100,sigma:.2,S:100,K:100,r:0,dividend:0,side:'call',example:true}
let edits={D:25,sigma:.4}
function adjust(key,value){
 const before=boardTrial(example,edits)
 edits=changeSlider(example,edits,key,value)
 const after=boardTrial(example,edits)
 return movement(example,before,key,after,'未动')
}
const next=adjust('D',26)
assert.match(next,/25 天 调到 26 天，钉板变长/)
assert.match(next,/−0.08341 变成 −0.08179/)
assert.match(adjust('D',25),/26 天 调到 25 天，钉板变短/)
assert.match(adjust('sigma',39.99),/40.00% 调到 39.99%.*变窄/)
assert.match(adjust('sigma',40),/39.99% 调到 40.00%.*变宽/)
assert.match(adjust('S',102),/入口向右/)
assert.match(adjust('S',101),/入口向左/)
assert.match(adjust('K',99),/隔板向左/)
assert.match(adjust('K',100),/隔板向右/)
assert.match(adjust('r',1),/隔板向左/)
assert.match(adjust('r',.5),/隔板向右/)
assert.equal(adjust('r',.5),'未动')
console.log('A/B preset, previous gesture, return to initial tick and isolated direction checks passed.')
