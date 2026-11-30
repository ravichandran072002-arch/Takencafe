package com.takencafe.ravi.fresh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "RaviExports")
public class RaviExports extends Plugin {
    @PluginMethod
    public void exportFile(PluginCall call) {
        String name = call.getString("filename", ""), mime = call.getString("mime", ""), action = call.getString("action", "");
        String encoded = call.getString("data", "");
        if (!name.matches("[A-Za-z0-9_.-]{1,150}\\.(xlsx|pdf|json)") || !(mime.equals("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") || mime.equals("application/pdf") || mime.equals("application/json")) || encoded.length()>28000000) {
            call.reject("Invalid export file."); return;
        }
        try {
            if (action.equals("save")) {
                Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(mime); intent.putExtra(Intent.EXTRA_TITLE,name);
                startActivityForResult(call,intent,"saveResult");return;
            }
            if (!action.equals("open") && !action.equals("share")) {call.reject("Invalid export choice.");return;}
            File dir=new File(getContext().getCacheDir(),"exports");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("Cannot create export folder.");
            File file=new File(dir,name);
            try(FileOutputStream out=new FileOutputStream(file)){out.write(Base64.decode(encoded,Base64.DEFAULT));}
            Uri uri=FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",file);
            Intent intent=new Intent(action.equals("open")?Intent.ACTION_VIEW:Intent.ACTION_SEND);
            if (action.equals("open")) intent.setDataAndType(uri,mime);
            else {intent.setType(mime); intent.putExtra(Intent.EXTRA_STREAM,uri);}
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(intent,action.equals("open")?"Open report with":"Share report"));
            call.resolve();
        }catch(Exception e){call.reject("Cannot open this report. Install an Excel-compatible app or use Save file.");}
    }
    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if(call==null)return;
        if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null){call.resolve();return;}
        Uri uri=result.getData().getData();
        try(OutputStream out=getContext().getContentResolver().openOutputStream(uri)){
            if(out==null)throw new Exception("Cannot write file");
            out.write(Base64.decode(call.getString("data",""),Base64.DEFAULT));
            JSObject response=new JSObject();response.put("saved",true);call.resolve(response);
        }catch(Exception e){call.reject("Could not save report. Try a different folder.");}
    }
}
