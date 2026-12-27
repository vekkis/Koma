const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING_CONFIG = `        release {
            def storeFilePath = findProperty('SIVU_UPLOAD_STORE_FILE') ?: System.getenv('SIVU_UPLOAD_STORE_FILE')
            if (storeFilePath) {
                storeFile file(storeFilePath)
                storePassword(findProperty('SIVU_UPLOAD_STORE_PASSWORD') ?: System.getenv('SIVU_UPLOAD_STORE_PASSWORD'))
                keyAlias(findProperty('SIVU_UPLOAD_KEY_ALIAS') ?: System.getenv('SIVU_UPLOAD_KEY_ALIAS'))
                keyPassword(findProperty('SIVU_UPLOAD_KEY_PASSWORD') ?: System.getenv('SIVU_UPLOAD_KEY_PASSWORD'))
            }
        }`;

const RELEASE_BUILD_TYPE_SIGNING_LINE =
  "signingConfig((findProperty('SIVU_UPLOAD_STORE_FILE') ?: System.getenv('SIVU_UPLOAD_STORE_FILE')) ? signingConfigs.release : signingConfigs.debug)";

/**
 * Injects optional release signing configuration driven by Gradle properties
 * or environment variables (SIVU_UPLOAD_STORE_FILE, SIVU_UPLOAD_STORE_PASSWORD,
 * SIVU_UPLOAD_KEY_ALIAS, SIVU_UPLOAD_KEY_PASSWORD). Falls back to debug signing
 * when SIVU_UPLOAD_STORE_FILE is not set.
 *
 * @param {string} buildGradle
 * @returns {string}
 */
function applyAndroidReleaseSigning(buildGradle) {
  if (buildGradle.includes('SIVU_UPLOAD_STORE_FILE')) {
    return buildGradle;
  }

  const signingConfigsPattern = /(signingConfigs\s*\{[^{}]*\bdebug\s*\{[^}]*\})/;
  if (!signingConfigsPattern.test(buildGradle)) {
    throw new Error(
      'withAndroidReleaseSigning: Could not find signingConfigs.debug block in android/app/build.gradle.'
    );
  }

  let updated = buildGradle.replace(
    signingConfigsPattern,
    `$1\n${RELEASE_SIGNING_CONFIG}`
  );

  const releaseBuildTypePattern =
    /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[^{}]*?)(signingConfig\s+signingConfigs\.debug)/;
  if (!releaseBuildTypePattern.test(updated)) {
    throw new Error(
      'withAndroidReleaseSigning: Could not find signingConfig signingConfigs.debug inside buildTypes.release in android/app/build.gradle.'
    );
  }

  updated = updated.replace(
    releaseBuildTypePattern,
    `$1${RELEASE_BUILD_TYPE_SIGNING_LINE}`
  );

  return updated;
}

function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (modConfig) => {
    modConfig.modResults.contents = applyAndroidReleaseSigning(
      modConfig.modResults.contents
    );
    return modConfig;
  });
}

withAndroidReleaseSigning.applyAndroidReleaseSigning = applyAndroidReleaseSigning;

module.exports = withAndroidReleaseSigning;
