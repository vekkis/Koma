// Jest setup for sivu unit tests
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
    clear: jest.fn(async () => undefined),
  },
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true, type: 'wifi' })),
    addEventListener: jest.fn(() => () => undefined),
  },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: jest.fn(async () => ({ resultCode: 0 })),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.0.4' } },
}));

jest.mock('expo-linking', () => ({
  openURL: jest.fn(async () => true),
}));

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    exists = false;
    size = 0;
    contentUri = 'content://com.vekkis.sivu.provider/mock-cache/sivu-update.apk';
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    create() {
      this.exists = true;
    }
    async write() {
      this.exists = true;
    }
    delete() {
      this.exists = false;
      this.size = 0;
    }
    async move(dest: MockFile) {
      dest.exists = true;
      dest.size = this.size;
      this.exists = false;
    }
    static async downloadFileAsync(_url: string, dest: MockFile) {
      dest.exists = true;
      return dest;
    }
  }
  class MockDirectory {
    uri: string;
    exists = false;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    create() {
      this.exists = true;
    }
    delete() {
      this.exists = false;
    }
  }
  return {
    Paths: { document: { uri: 'file:///mock-docs' }, cache: { uri: 'file:///mock-cache' } },
    File: MockFile,
    Directory: MockDirectory,
  };
});
