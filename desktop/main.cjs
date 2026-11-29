const {app,BrowserWindow,shell}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
// Keep the previous Electron storage location after changing the display name.
const legacyPaths=['TakenCafe','takencafe'].map(name=>path.join(app.getPath('appData'),name));
const legacy=legacyPaths.find(dir=>fs.existsSync(path.join(dir,'Local Storage'))) || legacyPaths.find(dir=>fs.existsSync(dir));
if(legacy) app.setPath('userData',legacy);
function createWindow(){
 const win=new BrowserWindow({width:1280,height:850,icon:path.join(__dirname,'icon.png'),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
 win.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith('https://'))shell.openExternal(url);return {action:'deny'};});
 win.webContents.on('will-navigate',(event,url)=>{if(url!==win.webContents.getURL()){event.preventDefault();if(url.startsWith('https://'))shell.openExternal(url);}});
 win.loadFile(path.join(__dirname,'index.html'));
}
app.whenReady().then(()=>{createWindow();app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)createWindow();});});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
