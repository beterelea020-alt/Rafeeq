import React, { useState, useEffect, useRef } from 'react';
import { 
  StyleSheet, Text, View, TouchableOpacity, ScrollView, 
  SafeAreaView, StatusBar, Dimensions, TextInput, Switch,
  Vibration, Alert, Platform, AppState
} from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from 'expo-av';

const { width, height } = Dimensions.get('window');

const COLORS = {
  primary: '#2B5BA9', primaryLight: '#E8F0FE', secondary: '#1A3A6B',
  accent: '#4CAF50', accentLight: '#E8F5E9', danger: '#E53935',
  dangerLight: '#FFEBEE', warning: '#FF9800', warningLight: '#FFF3E0',
  bg: '#F5F7FA', card: '#FFFFFF', text: '#1A1A2E', textLight: '#6B7280',
  border: '#E5E7EB'
};

// Configure notifications
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    priority: Notifications.AndroidImportance.MAX,
  }),
});

// Storage keys
const KEYS = {
  MEDICINES: '@meds',
  SETTINGS: '@settings',
  HISTORY: '@history',
  EMERGENCY: '@emergency',
};

// Default medicines
const DEFAULT_MEDS = [
  { id: '1', name: 'دواء الضغط', time: '08:00', period: 'صباحاً', meal: 'بعد الأكل', taken: false, missed: 0, alarmId: null },
  { id: '2', name: 'دواء السكر', time: '14:00', period: 'بعد الظهر', meal: 'قبل الأكل', taken: false, missed: 0, alarmId: null },
  { id: '3', name: 'فيتامين د', time: '20:00', period: 'مساءً', meal: 'بعد الأكل', taken: false, missed: 0, alarmId: null },
];

export default function App() {
  const [screen, setScreen] = useState('welcome');
  const [medicines, setMedicines] = useState(DEFAULT_MEDS);
  const [settings, setSettings] = useState({
    soundEnabled: true,
    vibrationEnabled: true,
    voiceEnabled: true,
    snoozeMinutes: 10,
    emergencyNumber: '123',
    familyNumber: '',
    seniorMode: true,
    fontSize: 'large',
  });
  const [history, setHistory] = useState([]);
  const [sound, setSound] = useState();
  const appState = useRef(AppState.currentState);

  // Load data on start
  useEffect(() => {
    loadData();
    requestPermissions();
    setupNotifications();

    // Listen for app state changes
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        loadData();
      }
      appState.current = nextAppState;
    });

    return () => subscription.remove();
  }, []);

  // Schedule alarms when medicines change
  useEffect(() => {
    scheduleAllAlarms();
  }, [medicines]);

  const requestPermissions = async () => {
    const { status: notifStatus } = await Notifications.requestPermissionsAsync();
    const { status: locStatus } = await Location.requestForegroundPermissionsAsync();

    if (notifStatus !== 'granted') {
      Alert.alert('تنبيه', 'التطبيق محتاج إذن الإشعارات عشان ينبهك بالدواء');
    }
  };

  const setupNotifications = () => {
    // Listen to notification responses
    Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data;
      if (data?.screen) {
        setScreen(data.screen);
      }
      if (data?.action === 'take') {
        takeMedicine(data.medicineId);
      }
      if (data?.action === 'snooze') {
        snoozeAlarm(data.medicineId);
      }
    });
  };

  const loadData = async () => {
    try {
      const medsData = await AsyncStorage.getItem(KEYS.MEDICINES);
      const settingsData = await AsyncStorage.getItem(KEYS.SETTINGS);
      const historyData = await AsyncStorage.getItem(KEYS.HISTORY);

      if (medsData) setMedicines(JSON.parse(medsData));
      if (settingsData) setSettings(JSON.parse(settingsData));
      if (historyData) setHistory(JSON.parse(historyData));
    } catch (e) {
      console.log('Load error:', e);
    }
  };

  const saveData = async (newMeds, newSettings, newHistory) => {
    try {
      if (newMeds) await AsyncStorage.setItem(KEYS.MEDICINES, JSON.stringify(newMeds));
      if (newSettings) await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify(newSettings));
      if (newHistory) await AsyncStorage.setItem(KEYS.HISTORY, JSON.stringify(newHistory));
    } catch (e) {
      console.log('Save error:', e);
    }
  };

  // ALARM FUNCTIONS
  const scheduleAllAlarms = async () => {
    // Cancel all existing
    await Notifications.cancelAllScheduledNotificationsAsync();

    // Schedule new alarms for each medicine
    for (const med of medicines) {
      if (!med.taken) {
        await scheduleAlarm(med);
      }
    }
  };

  const scheduleAlarm = async (medicine) => {
    const [hours, minutes] = medicine.time.split(':').map(Number);

    // Create trigger for daily at specified time
    const trigger = {
      hour: hours,
      minute: minutes,
      repeats: true,
    };

    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: '⏰ وقت الدواء!',
        body: `خد ${medicine.name} دلوقتي - ${medicine.meal}`,
        sound: 'alarm-sound.wav',
        priority: 'max',
        vibrate: [0, 500, 200, 500, 200, 500, 200, 500],
        data: { 
          medicineId: medicine.id,
          screen: 'alarm',
          action: 'take'
        },
        categoryIdentifier: 'medicine',
      },
      trigger,
    });

    return notificationId;
  };

  const snoozeAlarm = async (medicineId) => {
    const med = medicines.find(m => m.id === medicineId);
    if (!med) return;

    // Schedule snooze
    const snoozeId = await Notifications.scheduleNotificationAsync({
      content: {
        title: '⏰ تذكير الدواء!',
        body: `ما تنساش ${med.name}!`,
        sound: 'alarm-sound.wav',
        priority: 'max',
        vibrate: [0, 500, 200, 500],
        data: { 
          medicineId: med.id,
          screen: 'alarm',
          action: 'take'
        },
      },
      trigger: {
        seconds: settings.snoozeMinutes * 60,
      },
    });

    Alert.alert('تم', `هنذكرك تاني بعد ${settings.snoozeMinutes} دقايق`);
  };

  // VOICE & SOUND
  const playAlarmSound = async () => {
    if (!settings.soundEnabled) return;

    try {
      const { sound } = await Audio.Sound.createAsync(
        require('./assets/alarm-sound.wav'),
        { shouldPlay: true, isLooping: true }
      );
      setSound(sound);
    } catch (e) {
      console.log('Sound error:', e);
    }
  };

  const stopAlarmSound = async () => {
    if (sound) {
      await sound.stopAsync();
      await sound.unloadAsync();
    }
  };

  const vibrate = () => {
    if (settings.vibrationEnabled) {
      Vibration.vibrate([0, 500, 200, 500, 200, 500, 200, 500]);
    }
  };

  const speak = async (text) => {
    if (!settings.voiceEnabled) return;

    try {
      await Speech.stop();
      await Speech.speak(text, {
        language: 'ar-EG',
        rate: 0.7,
        pitch: 1.0,
        volume: 1.0,
      });
    } catch (e) {
      console.log('Speech error:', e);
    }
  };

  // MEDICINE ACTIONS
  const takeMedicine = async (id) => {
    const updated = medicines.map(m => 
      m.id === id ? { ...m, taken: true, missed: 0 } : m
    );
    setMedicines(updated);
    saveData(updated, null, null);

    // Cancel alarm
    await Notifications.cancelScheduledNotificationAsync(medicines.find(m => m.id === id)?.alarmId);

    // Stop sound
    await stopAlarmSound();

    // Feedback
    vibrate();
    speak('تم أخذ الدواء بنجاح! صحتك في أمان');

    // Add to history
    const newHistory = [...history, {
      id: Date.now().toString(),
      medicineId: id,
      medicineName: medicines.find(m => m.id === id)?.name,
      action: 'taken',
      timestamp: new Date().toISOString(),
    }];
    setHistory(newHistory);
    saveData(null, null, newHistory);
  };

  const missMedicine = async (id) => {
    const med = medicines.find(m => m.id === id);
    if (!med) return;

    const newMissed = med.missed + 1;
    const updated = medicines.map(m => 
      m.id === id ? { ...m, missed: newMissed } : m
    );
    setMedicines(updated);
    saveData(updated, null, null);

    // Check if missed 3 times
    if (newMissed >= 3) {
      vibrate();
      speak('تحذير! تجاهلت الدواء 3 مرات');
      setScreen('emergency');
    } else {
      // Snooze
      await snoozeAlarm(id);
    }
  };

  // EMERGENCY
  const callEmergency = () => {
    const phone = settings.emergencyNumber || '123';
    Linking.openURL(`tel:${phone}`);
  };

  const callFamily = () => {
    if (settings.familyNumber) {
      Linking.openURL(`tel:${settings.familyNumber}`);
    } else {
      Alert.alert('تنبيه', 'ما فيش رقم عيلة مسجل. سجل رقم في الإعدادات');
    }
  };

  const findPharmacy = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('تنبيه', 'محتاج إذن الموقع');
        return;
      }

      const location = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = location.coords;

      // Open maps with pharmacy search
      const url = Platform.select({
        ios: `maps://?q=صيدلية&ll=${latitude},${longitude}`,
        android: `geo:${latitude},${longitude}?q=صيدلية`,
      });

      Linking.openURL(url);
    } catch (e) {
      Alert.alert('خطأ', 'مقدرش ألاقي الموقع');
    }
  };

  // SCREENS
  const WelcomeScreen = () => (
    <View style={styles.welcomeContainer}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFF" />
      <Text style={styles.welcomeLogo}>رفيق الدواء</Text>
      <Text style={styles.welcomeSub}>❤️ رفيقك كل يوم</Text>

      <View style={styles.avatarContainer}>
        <View style={styles.avatarCircle}>
          <Text style={styles.avatarEmoji}>👴</Text>
        </View>
        <Text style={styles.heartFloat1}>❤️</Text>
        <Text style={styles.heartFloat2}>💚</Text>
      </View>

      <Text style={styles.welcomeDesc}>
        هنذكرك بدولك في معاده{'\n'}بصوت واهتزاز زي المنبه{'\n'}حتى لو التطبيق مقفول
      </Text>

      <TouchableOpacity style={styles.btnPrimary} onPress={() => setScreen('home')}>
        <Text style={styles.btnPrimaryText}>← أبدأ الاستخدام</Text>
      </TouchableOpacity>
    </View>
  );

  const HomeScreen = () => {
    const next = medicines.find(m => !m.taken) || medicines[0];
    const upcoming = medicines.filter(m => m.id !== next?.id && !m.taken);

    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={COLORS.card} />

        <View style={styles.header}>
          <Text style={styles.headerIcon}>☰</Text>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>اليوم</Text>
            <Text style={styles.headerDate}>{new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
          </View>
          <TouchableOpacity onPress={() => setScreen('alarm')}>
            <Text style={styles.headerIcon}>🔔</Text>
            {medicines.some(m => !m.taken) && <View style={styles.badge}><Text style={styles.badgeText}>{medicines.filter(m => !m.taken).length}</Text></View>}
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.card}><Text style={styles.sectionTitle}>الدواء القادم</Text></View>

          {next && (
            <View style={styles.medCard}>
              <View style={styles.medTopLine} />
              <Text style={styles.bigEmoji}>💊</Text>
              <Text style={styles.medName}>{next.name}</Text>
              <Text style={styles.medMeal}>{next.meal}</Text>
              <Text style={styles.medTime}>{next.time}</Text>
              <Text style={styles.medPeriod}>{next.period}</Text>

              <TouchableOpacity 
                style={[styles.btnTake, next.taken && styles.btnTaken]} 
                onPress={() => takeMedicine(next.id)}
                disabled={next.taken}
              >
                <Text style={styles.btnTakeText}>
                  {next.taken ? '✓ تم أخذ الدواء' : '✓ خد الدوا دلوقتي'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.grid}>
            {upcoming.map(m => (
              <View key={m.id} style={styles.gridCard}>
                <Text style={styles.bigEmoji}>⏰</Text>
                <Text style={styles.gridTime}>{m.time}</Text>
                <Text style={styles.gridLabel}>{m.period}</Text>
                <Text style={styles.gridName}>{m.name}</Text>
              </View>
            ))}
          </View>

          <View style={{ height: 120 }} />
        </ScrollView>

        <View style={styles.bottomNav}>
          <TouchableOpacity style={[styles.navItem, styles.navActive]} onPress={() => {}}>
            <Text style={styles.navEmoji}>🏠</Text>
            <Text style={styles.navLabel}>الرئيسية</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.navItem} onPress={() => setScreen('prescription')}>
            <Text style={styles.navEmoji}>📷</Text>
            <Text style={styles.navLabel}>وصفتي</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.navItem} onPress={() => setScreen('list')}>
            <Text style={styles.navEmoji}>💊</Text>
            <Text style={styles.navLabel}>الأدوية</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.navItem} onPress={() => setScreen('settings')}>
            <Text style={styles.navEmoji}>⚙️</Text>
            <Text style={styles.navLabel}>الإعدادات</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  };

  const AlarmScreen = () => {
    const [currentMed, setCurrentMed] = useState(medicines.find(m => !m.taken));

    useEffect(() => {
      playAlarmSound();
      vibrate();
      speak(`يا حاج، خد ${currentMed?.name} دلوقتي. ${currentMed?.meal}`);

      return () => {
        stopAlarmSound();
      };
    }, []);

    return (
      <View style={styles.alarmContainer}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.danger} />

        <Text style={styles.alarmTitle}>⏰ وقت الدواء!</Text>
        <Text style={styles.alarmEmoji}>💊</Text>
        <Text style={styles.alarmMedName}>{currentMed?.name}</Text>
        <Text style={styles.alarmMedMeal}>{currentMed?.meal}</Text>

        <TouchableOpacity style={styles.btnAlarmTake} onPress={() => { takeMedicine(currentMed?.id); setScreen('home'); }}>
          <Text style={styles.btnAlarmText}>✓ خد الدوا دلوقتي</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.btnAlarmSnooze} onPress={() => { snoozeAlarm(currentMed?.id); setScreen('home'); }}>
          <Text style={styles.btnAlarmSnoozeText}>⏰ تأجيل 10 دقايق</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.btnAlarmSkip} onPress={() => { missMedicine(currentMed?.id); setScreen('home'); }}>
          <Text style={styles.btnAlarmSkipText}>✗ لم أخذ الدواء</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const EmergencyScreen = () => (
    <View style={styles.emergencyContainer}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFF8E1" />

      <View style={styles.emergencyHeader}>
        <Text style={styles.emergencyTitle}>⚠️ تنبيه طوارئ</Text>
      </View>

      <View style={styles.emergencyAvatar}>
        <Text style={styles.bigEmoji}>😟</Text>
      </View>

      <Text style={styles.emergencyMsg}>
        لم يتم أخذ الدواء{'\n'}لـ 3 مرات متتالية!
      </Text>

      <Text style={styles.emergencySub}>
        صحتك تهمنا جداً{'\n'}اختار إجراء سريع:
      </Text>

      <TouchableOpacity style={styles.btnEmergency} onPress={callFamily}>
        <Text style={styles.btnEmergencyText}>📞 اتصل بولدي / ولية الأمر</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.btnPharmacy} onPress={findPharmacy}>
        <Text style={styles.btnPharmacyText}>📍 أقرب صيدلية من مكاني</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.btnCallEmergency} onPress={callEmergency}>
        <Text style={styles.btnCallEmergencyText}>🚨 اتصل بالطوارئ (123)</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.btnDismiss} onPress={() => setScreen('home')}>
        <Text style={styles.btnDismissText}>تجاهل التنبيه</Text>
      </TouchableOpacity>
    </View>
  );

  const renderScreen = () => {
    switch(screen) {
      case 'welcome': return <WelcomeScreen />;
      case 'home': return <HomeScreen />;
      case 'alarm': return <AlarmScreen />;
      case 'emergency': return <EmergencyScreen />;
      // Add more screens...
      default: return <WelcomeScreen />;
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {renderScreen()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  welcomeContainer: { flex: 1, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center', padding: 24 },
  welcomeLogo: { fontSize: 32, fontWeight: '900', color: COLORS.primary, marginBottom: 8 },
  welcomeSub: { fontSize: 16, color: COLORS.textLight, marginBottom: 32 },
  avatarContainer: { width: 200, height: 200, alignItems: 'center', justifyContent: 'center', position: 'relative', marginVertical: 20 },
  avatarCircle: { width: 180, height: 180, borderRadius: 90, backgroundColor: '#F5E6D3', alignItems: 'center', justifyContent: 'center' },
  avatarEmoji: { fontSize: 80 },
  heartFloat1: { position: 'absolute', top: -10, right: 20, fontSize: 24 },
  heartFloat2: { position: 'absolute', bottom: 20, left: 10, fontSize: 20 },
  welcomeDesc: { fontSize: 16, color: COLORS.text, textAlign: 'center', lineHeight: 24, marginVertical: 32 },
  btnPrimary: { backgroundColor: COLORS.accent, paddingVertical: 18, paddingHorizontal: 40, borderRadius: 50, alignItems: 'center', minWidth: 280, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 8, elevation: 4 },
  btnPrimaryText: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COLORS.card, paddingHorizontal: 16, paddingTop: 50, paddingBottom: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 2 },
  headerIcon: { fontSize: 28, padding: 8 },
  headerCenter: { alignItems: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text },
  headerDate: { fontSize: 12, color: COLORS.textLight, marginTop: 2 },
  badge: { position: 'absolute', top: 4, right: 4, width: 18, height: 18, backgroundColor: COLORS.danger, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  scroll: { flex: 1 },
  card: { backgroundColor: COLORS.card, borderRadius: 20, padding: 16, marginHorizontal: 16, marginTop: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 3 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text },
  medCard: { backgroundColor: COLORS.card, borderRadius: 24, padding: 24, marginHorizontal: 16, marginTop: 8, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.12, shadowRadius: 30, elevation: 5, position: 'relative', overflow: 'hidden' },
  medTopLine: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: COLORS.primary },
  bigEmoji: { fontSize: 60 },
  medName: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginTop: 16 },
  medMeal: { fontSize: 14, color: COLORS.textLight, marginTop: 4 },
  medTime: { fontSize: 40, fontWeight: '900', color: COLORS.primary, marginTop: 16 },
  medPeriod: { fontSize: 16, color: COLORS.textLight, marginBottom: 20 },
  btnTake: { backgroundColor: COLORS.accent, paddingVertical: 18, paddingHorizontal: 32, borderRadius: 50, width: '100%', alignItems: 'center' },
  btnTaken: { backgroundColor: '#9E9E9E' },
  btnTakeText: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  grid: { flexDirection: 'row', marginHorizontal: 16, marginTop: 16, gap: 12 },
  gridCard: { flex: 1, backgroundColor: COLORS.card, borderRadius: 20, padding: 16, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 3 },
  gridTime: { fontSize: 18, fontWeight: '800', color: COLORS.primary, marginTop: 8 },
  gridLabel: { fontSize: 12, color: COLORS.textLight, marginTop: 4 },
  gridName: { fontSize: 14, fontWeight: '600', color: COLORS.text, marginTop: 2 },
  bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#FFF', flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 12, paddingBottom: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 20, elevation: 10 },
  navItem: { alignItems: 'center', padding: 4 },
  navActive: { color: COLORS.primary },
  navEmoji: { fontSize: 24, marginBottom: 4 },
  navLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textLight },
  alarmContainer: { flex: 1, backgroundColor: COLORS.danger, alignItems: 'center', justifyContent: 'center', padding: 40 },
  alarmTitle: { fontSize: 28, fontWeight: '900', color: '#FFF', marginBottom: 20 },
  alarmEmoji: { fontSize: 100, marginVertical: 20 },
  alarmMedName: { fontSize: 32, fontWeight: '900', color: '#FFF', marginTop: 20 },
  alarmMedMeal: { fontSize: 18, color: 'rgba(255,255,255,0.9)', marginBottom: 40 },
  btnAlarmTake: { backgroundColor: COLORS.accent, padding: 20, borderRadius: 50, width: '100%', maxWidth: 320, alignItems: 'center', marginBottom: 16 },
  btnAlarmText: { color: '#FFF', fontSize: 20, fontWeight: '700' },
  btnAlarmSnooze: { backgroundColor: 'rgba(255,255,255,0.2)', padding: 16, borderRadius: 50, width: '100%', maxWidth: 320, alignItems: 'center', marginBottom: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' },
  btnAlarmSnoozeText: { color: '#FFF', fontSize: 16, fontWeight: '600' },
  btnAlarmSkip: { backgroundColor: 'rgba(0,0,0,0.3)', padding: 16, borderRadius: 50, width: '100%', maxWidth: 320, alignItems: 'center' },
  btnAlarmSkipText: { color: '#FFF', fontSize: 16 },
  emergencyContainer: { flex: 1, backgroundColor: '#FFF8E1', alignItems: 'center', padding: 32 },
  emergencyHeader: { marginBottom: 24 },
  emergencyTitle: { fontSize: 24, fontWeight: '900', color: COLORS.danger },
  emergencyAvatar: { width: 120, height: 120, borderRadius: 60, backgroundColor: '#F5E6D3', alignItems: 'center', justifyContent: 'center', marginBottom: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.1, shadowRadius: 25, elevation: 5 },
  emergencyMsg: { fontSize: 22, fontWeight: '700', color: COLORS.text, textAlign: 'center', lineHeight: 32, marginBottom: 8 },
  emergencySub: { fontSize: 16, color: COLORS.textLight, textAlign: 'center', lineHeight: 24, marginBottom: 32 },
  btnEmergency: { backgroundColor: COLORS.primary, padding: 18, borderRadius: 50, width: '100%', alignItems: 'center', marginBottom: 12 },
  btnEmergencyText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  btnPharmacy: { backgroundColor: COLORS.accent, padding: 18, borderRadius: 50, width: '100%', alignItems: 'center', marginBottom: 12 },
  btnPharmacyText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  btnCallEmergency: { backgroundColor: COLORS.danger, padding: 18, borderRadius: 50, width: '100%', alignItems: 'center', marginBottom: 20 },
  btnCallEmergencyText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  btnDismiss: { borderWidth: 2, borderColor: COLORS.border, padding: 14, borderRadius: 50, width: '100%', alignItems: 'center' },
  btnDismissText: { color: COLORS.textLight, fontSize: 16, fontWeight: '600' },
});
