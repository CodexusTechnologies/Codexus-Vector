// Codexus Vector for HarmonyOS. The editor runs inside ArkWeb from the bundled rawfile build,
// and a small bridge lets it save exports through the system document picker.
import { webview } from '@kit.ArkWeb';
import { picker, fileIo as fs } from '@kit.CoreFileKit';
import { buffer } from '@kit.ArkTS';
import { common } from '@kit.AbilityKit';
import { promptAction } from '@kit.ArkUI';

class CodexusHarmonyBridge {
  private context: common.UIAbilityContext;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  // Called from JavaScript: window.codexusHarmony.saveFile(name, base64)
  saveFile(name: string, base64: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const options = new picker.DocumentSaveOptions();
      options.newFileNames = [name];
      const documentPicker = new picker.DocumentViewPicker(this.context);
      documentPicker.save(options).then((uris: Array<string>) => {
        if (!uris || uris.length === 0) {
          resolve(false);
          return;
        }
        const file = fs.openSync(uris[0], fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
        fs.writeSync(file.fd, buffer.from(base64, 'base64').buffer);
        fs.closeSync(file);
        promptAction.showToast({ message: `Saved ${name}` });
        resolve(true);
      }).catch(() => resolve(false));
    });
  }
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  bridge: CodexusHarmonyBridge = new CodexusHarmonyBridge(getContext(this) as common.UIAbilityContext);

  build() {
    Column() {
      Web({ src: $rawfile('index.html'), controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(true)
        .imageAccess(true)
        .zoomAccess(false)
        .javaScriptProxy({
          object: this.bridge,
          name: 'codexusHarmony',
          methodList: ['saveFile'],
          controller: this.controller
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#14162A')
  }

  onBackPress(): boolean {
    if (this.controller.accessBackward()) {
      this.controller.backward();
      return true;
    }
    return false;
  }
}
