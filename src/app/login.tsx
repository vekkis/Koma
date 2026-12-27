import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuthStore } from '@/auth/authStore';
import { isInsecureHttpUrl, normalizeServerUrl } from '@/auth/credentials';
import { colors } from '@/theme/colors';
import { getBottomInsetPadding, getHorizontalSafePadding } from '@/theme/safeArea';

type AuthMode = 'apiKey' | 'basic';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const safeHorizontal = getHorizontalSafePadding(insets, 18);
  const router = useRouter();
  const login = useAuthStore((state) => state.login);
  const isLoading = useAuthStore((state) => state.isLoading);

  const [serverUrl, setServerUrl] = useState('');
  const [authMode, setAuthMode] = useState<AuthMode>('apiKey');
  const [apiKey, setApiKey] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const apiKeyRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    const willHideSub =
      Platform.OS === 'ios'
        ? Keyboard.addListener('keyboardWillHide', () => {
            setKeyboardHeight(0);
          })
        : null;
    return () => {
      showSub.remove();
      hideSub.remove();
      willHideSub?.remove();
    };
  }, []);

  const scrollToInputs = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  const showHttpWarning = isInsecureHttpUrl(serverUrl);

  const handleSubmit = async () => {
    setLocalError(null);
    let normalizedUrl: string;
    try {
      normalizedUrl = normalizeServerUrl(serverUrl);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Virheellinen osoite.');
      return;
    }

    if (authMode === 'apiKey') {
      if (!apiKey.trim()) {
        setLocalError('Syötä Komga API-avain.');
        return;
      }
    } else {
      if (!email.trim() || !password) {
        setLocalError('Syötä sähköpostiosoite ja salasana.');
        return;
      }
    }

    try {
      await login(
        authMode === 'apiKey'
          ? { serverUrl: normalizedUrl, authType: 'apiKey', apiKey }
          : { serverUrl: normalizedUrl, authType: 'basic', email, password }
      );
      router.replace('/(tabs)');
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Yhteyden muodostaminen Komga-palvelimeen epäonnistui.'
      );
    }
  };

  const baseBottomPadding = getBottomInsetPadding(insets, 32, 32);
  const effectiveBottomPadding =
    Platform.OS === 'android' && keyboardHeight > 0
      ? Math.max(baseBottomPadding, keyboardHeight + 28)
      : baseBottomPadding;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.container,
          safeHorizontal,
          {
            justifyContent: keyboardHeight > 0 ? 'flex-start' : 'center',
            paddingTop: insets.top + (keyboardHeight > 0 ? 16 : 36),
            paddingBottom: effectiveBottomPadding,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        <View style={styles.card}>
          <View style={styles.brand}>
            <View style={styles.logoMark}>
              <Ionicons name="book" size={28} color={colors.textOnPrimary} />
            </View>
            <View>
              <Text style={styles.brandName}>sivu</Text>
              <Text style={styles.brandSub}>Komga-sarjakuva- ja mangalukija</Text>
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Komga-palvelimen osoite</Text>
            <TextInput
              style={styles.input}
              placeholder="https://komga.example.com"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="next"
              onSubmitEditing={() => {
                if (authMode === 'apiKey') {
                  apiKeyRef.current?.focus();
                } else {
                  emailRef.current?.focus();
                }
              }}
              value={serverUrl}
              onChangeText={setServerUrl}
            />
          </View>

          {showHttpWarning ? (
            <View style={styles.warningBox}>
              <Ionicons name="warning-outline" size={18} color={colors.warning} />
              <Text style={styles.warningText}>
                Käytät salaamatonta HTTP-yhteyttä. Tämä sopii kotiverkkoon, mutta julkisessa verkossa suosittelemme HTTPS:ää.
              </Text>
            </View>
          ) : null}

          <View style={styles.segment}>
            <Pressable
              style={[styles.segmentBtn, authMode === 'apiKey' && styles.segmentActive]}
              onPress={() => {
                setAuthMode('apiKey');
                setLocalError(null);
              }}
            >
              <Text
                style={[
                  styles.segmentText,
                  authMode === 'apiKey' && styles.segmentTextActive,
                ]}
              >
                API-avain
              </Text>
            </Pressable>
            <Pressable
              style={[styles.segmentBtn, authMode === 'basic' && styles.segmentActive]}
              onPress={() => {
                setAuthMode('basic');
                setLocalError(null);
              }}
            >
              <Text
                style={[
                  styles.segmentText,
                  authMode === 'basic' && styles.segmentTextActive,
                ]}
              >
                Sähköposti & salasana
              </Text>
            </Pressable>
          </View>

          {authMode === 'apiKey' ? (
            <View style={styles.field}>
              <Text style={styles.label}>API-avain (X-API-Key)</Text>
              <TextInput
                ref={apiKeyRef}
                style={styles.input}
                placeholder="Liitä Komgan API-avain"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                returnKeyType="go"
                onFocus={scrollToInputs}
                onSubmitEditing={() => void handleSubmit()}
                value={apiKey}
                onChangeText={setApiKey}
              />
              <Text style={styles.hint}>
                Luo avain Komgan käyttöliittymässä: Oma tili → API-avaimet.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>Sähköposti</Text>
                <TextInput
                  ref={emailRef}
                  style={styles.input}
                  placeholder="nimi@example.com"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  returnKeyType="next"
                  onFocus={scrollToInputs}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  value={email}
                  onChangeText={setEmail}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Salasana</Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    ref={passwordRef}
                    style={[styles.input, styles.passwordInput]}
                    placeholder="Salasana"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry={!showPassword}
                    returnKeyType="go"
                    onFocus={scrollToInputs}
                    onSubmitEditing={() => void handleSubmit()}
                    value={password}
                    onChangeText={setPassword}
                  />
                  <Pressable
                    style={styles.eyeBtn}
                    onPress={() => setShowPassword((v) => !v)}
                    hitSlop={8}
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={colors.textSecondary}
                    />
                  </Pressable>
                </View>
              </View>
            </>
          )}

          {localError ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{localError}</Text>
            </View>
          ) : null}

          <Pressable
            style={[styles.submitBtn, isLoading && styles.submitDisabled]}
            onPress={() => void handleSubmit()}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.textOnPrimary} />
            ) : (
              <>
                <Ionicons name="log-in-outline" size={19} color={colors.textOnPrimary} />
                <Text style={styles.submitText}>Testaa yhteys ja kirjaudu</Text>
              </>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 22,
    gap: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 4,
  },
  logoMark: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  brandSub: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  field: {
    gap: 6,
  },
  label: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 15,
  },
  passwordWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 44,
  },
  eyeBtn: {
    position: 'absolute',
    right: 12,
    padding: 4,
  },
  hint: {
    color: colors.textMuted,
    fontSize: 12,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderRadius: 11,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: colors.surfaceElevated,
  },
  segmentText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: colors.text,
  },
  warningBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.warningMuted,
    borderRadius: 10,
    padding: 11,
    alignItems: 'flex-start',
  },
  warningText: {
    color: colors.warning,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  errorBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.dangerMuted,
    borderRadius: 10,
    padding: 11,
    alignItems: 'center',
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
    flex: 1,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 4,
  },
  submitDisabled: {
    opacity: 0.7,
  },
  submitText: {
    color: colors.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
});
