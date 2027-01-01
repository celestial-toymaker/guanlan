import fs from 'node:fs';
const names='search star star-off arrow-right arrow-up-right arrow-down-right arrow-left arrow-up arrow-down arrow-down-up arrow-right-left arrows-up-from-line chevron-down chevron-up chevron-left chevron-right check chevrons-up-down chart-no-axes-column chart-column chart-line chart-pie plus minus x circle-plus circle-check circle-alert circle-help info shield-check calendar-days calendar-clock calendar clock-3 refresh-cw database settings-2 settings sliders-horizontal funnel globe globe-2 globe-lock book-open book-open-text clipboard-list list-filter list-ordered list-restart scale wallet wallet-cards briefcase-business layout-grid rows-3 rows-2 align-left network square-arrow-out-up-right external-link landmark coins banknote circle-dollar-sign building-2 chart-scatter layers layers-3 box boxes eye eye-off lock-keyhole lock-keyhole-open download file-text file-down trending-up trending-down chart-spline chart-column-increasing scan-line git-compare-arrows columns-2 bookmark bookmark-plus gauge columns-3 panel-right-open panel-right-close dots-3 ellipsis menu line-chart table-2 circle-dashed target notebook-text history ban watch clock copy triangle-alert rotate-ccw chart-area activity percent calculator save trash-2 inbox monitor smartphone moon sun'.split(' ');
const symbols={};
for(const name of names){
 const f='node_modules/lucide-static/icons/'+name+'.svg';
 if(!fs.existsSync(f)){console.info('unused',name);continue}
 const svg=fs.readFileSync(f,'utf8');
 symbols[name]=svg.slice(svg.indexOf('>',svg.indexOf('<svg'))+1,svg.lastIndexOf('</svg>')).trim()
}
fs.writeFileSync('public/icons.js','export default '+JSON.stringify(symbols)+';\n');
fs.copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/inter.woff2');
for(const [folder,name] of [['lucide-static','icons'],['@fontsource-variable/inter','inter']])fs.copyFileSync('node_modules/'+folder+'/LICENSE','public/'+name+'-license.txt');
