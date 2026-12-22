// Publie une nouvelle version : node publier.js "Ce qui change"
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
process.chdir(__dirname);
const run = (c, ...a) => execFileSync(c, a, { stdio: 'inherit' });
const note = process.argv[2];
if (!note) { console.error('Il manque la phrase qui décrit la mise à jour.'); process.exit(1); }
if (!fs.existsSync('C:/dev/LaCote-cle/cle.properties')) { console.error('Clé de signature introuvable.'); process.exit(1); }
run('node', '--test', 'tests/core.test.js');
const props = fs.readFileSync('gradle.properties', 'utf8'), old = +props.match(/appVersion=(\d+)/)[1];
let first = false;
try { execFileSync('git', ['rev-parse', '-q', '--verify', 'refs/tags/v' + old], { stdio: 'ignore' }); } catch { first = true; }
const v = first ? old : old + 1;
fs.writeFileSync('gradle.properties', props.replace(/appVersion=\d+/, 'appVersion=' + v));
process.env.JAVA_HOME = 'C:\\Program Files\\Android\\Android Studio\\jbr';
try {
  execFileSync('cmd', ['/c', path.join(__dirname, 'gradlew.bat'), 'assembleRelease', '-q'], { stdio: 'inherit' });
} catch (e) { fs.writeFileSync('gradle.properties', props); throw e; }
const apk = path.join('app', 'build', 'lacote.apk');
fs.copyFileSync('app/build/outputs/apk/release/app-release.apk', apk);
run('git', 'add', '-A');
try { run('git', 'commit', '-q', '-m', `Version ${v} : ${note}`, '-m', 'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>'); } catch { console.log('Rien de nouveau à enregistrer'); }
run('git', 'tag', 'v' + v);
run('git', 'push', '-q', 'origin', 'HEAD', 'v' + v);
run('gh', 'release', 'create', 'v' + v, apk, '--title', 'Version ' + v, '--notes', note);
console.log('Version ' + v + ' publiée');
