import {Linking, NativeModules, Platform} from 'react-native';

type FileAccessNativeModule = {
  isExternalStorageManager(): Promise<boolean>;
  openAllFilesAccessSettings(): Promise<boolean>;
};

const nativeModule: FileAccessNativeModule | undefined =
  Platform.OS === 'android' ? NativeModules.FileAccess : undefined;

/**
 * Android 11+ requires MANAGE_EXTERNAL_STORAGE for direct path access to
 * shared storage. The app is sideloaded, so the user grants this from the
 * system settings screen. On other platforms this is always true.
 */
export async function hasAllFilesAccess(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  if (!nativeModule) {
    return false;
  }
  try {
    return await nativeModule.isExternalStorageManager();
  } catch {
    return false;
  }
}

export async function requestAllFilesAccess(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  try {
    if (nativeModule) {
      await nativeModule.openAllFilesAccessSettings();
      return;
    }
    await Linking.openSettings();
  } catch {
    await Linking.openSettings();
  }
}
