package io.github.mithraldream22.comixassembly;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AtelierLinkPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
