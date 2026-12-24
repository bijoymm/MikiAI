package com.mavxon.miki;

import com.getcapacitor.BridgeActivity;

import android.os.Bundle;
import com.mavxon.miki.updater.MikiUpdaterPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MikiUpdaterPlugin.class);
        registerPlugin(VideoDownloadPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
