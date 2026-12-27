import { applyAndroidReleaseSigning } from '../../plugins/withAndroidReleaseSigning';

const SAMPLE_BUILD_GRADLE = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}`;

describe('withAndroidReleaseSigning', () => {
  it('injects signingConfigs.release reading KOMA_UPLOAD_* properties and env vars', () => {
    const result = applyAndroidReleaseSigning(SAMPLE_BUILD_GRADLE);

    expect(result).toContain('signingConfigs {');
    expect(result).toContain('release {');
    expect(result).toContain('KOMA_UPLOAD_STORE_FILE');
    expect(result).toContain('KOMA_UPLOAD_STORE_PASSWORD');
    expect(result).toContain('KOMA_UPLOAD_KEY_ALIAS');
    expect(result).toContain('KOMA_UPLOAD_KEY_PASSWORD');
    expect(result).toContain("findProperty('KOMA_UPLOAD_STORE_FILE')");
    expect(result).toContain("System.getenv('KOMA_UPLOAD_STORE_FILE')");
  });

  it('keeps buildTypes.debug using signingConfigs.debug', () => {
    const result = applyAndroidReleaseSigning(SAMPLE_BUILD_GRADLE);
    const debugBlockMatch = result.match(
      /buildTypes\s*\{\s*debug\s*\{([^}]*)\}/
    );

    expect(debugBlockMatch).not.toBeNull();
    expect(debugBlockMatch![1]).toContain('signingConfig signingConfigs.debug');
    expect(debugBlockMatch![1]).not.toContain('signingConfigs.release');
  });

  it('updates buildTypes.release to select release signing when configured with debug fallback', () => {
    const result = applyAndroidReleaseSigning(SAMPLE_BUILD_GRADLE);
    const releaseBlockMatch = result.match(
      /buildTypes\s*\{[\s\S]*?\brelease\s*\{([^}]*)\}/
    );

    expect(releaseBlockMatch).not.toBeNull();
    expect(releaseBlockMatch![1]).toContain('? signingConfigs.release : signingConfigs.debug');
    expect(releaseBlockMatch![1]).toContain('KOMA_UPLOAD_STORE_FILE');
  });

  it('is idempotent when applied twice', () => {
    const once = applyAndroidReleaseSigning(SAMPLE_BUILD_GRADLE);
    const twice = applyAndroidReleaseSigning(once);

    expect(twice).toBe(once);
  });

  it('throws when signingConfigs.debug block is missing', () => {
    const invalid = `android {
    buildTypes {
        release {
            signingConfig signingConfigs.debug
        }
    }
}`;

    expect(() => applyAndroidReleaseSigning(invalid)).toThrow(
      /signingConfigs\.debug/
    );
  });

  it('throws when buildTypes.release signing line is missing', () => {
    const invalid = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        release {
            minifyEnabled true
        }
    }
}`;

    expect(() => applyAndroidReleaseSigning(invalid)).toThrow(
      /buildTypes\.release/
    );
  });
});
