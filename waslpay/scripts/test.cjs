'use strict';
const {execFileSync}=require('node:child_process');
const path=require('node:path');
process.chdir(path.resolve(__dirname,'..'));
// Historical SW and index tests assert the exact release they were written for.
const suites=['community-2.3','messages-2.2','household-access-2.3.1','safe-area-2.3.7',
 'household-message-summary-2.5.0','index-2.5.0','service-worker-2.5.0',
 'wasl-storage-2.3.8','platform-2.5.0','spending-2.4','association-2.5'];
for(const suite of suites){
 const stdout=execFileSync(process.execPath,['tests/'+suite+'.cjs'],{encoding:'utf8',stdio:['ignore','pipe','inherit']});
 process.stdout.write(stdout);
}
console.log(suites.length+' active suites passed.');
