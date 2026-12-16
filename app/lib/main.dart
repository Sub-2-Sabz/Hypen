import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:path_provider/path_provider.dart';
import 'package:rust_lib_hypen/api.dart' as bridge;
import 'theme/hypen_theme.dart';
import 'screens/home_screen.dart';

/// The Rust side reads the dictionary as plain files (spellbook has no
/// "load from bytes bundled in an .apk" concept), so the bundled asset
/// is copied out to a writable directory once per install, then reused.
Future<void> _copyAssetToFile(String assetPath, File dest) async {
  if (await dest.exists()) return;
  final data = await rootBundle.load(assetPath);
  final bytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
  await dest.writeAsBytes(bytes, flush: true);
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // flutter_rust_bridge must be initialized before any bridge.* call.
  await bridge.RustLib.init();

  final dir = await getApplicationSupportDirectory();
  final aff = File('${dir.path}/en_US.aff');
  final dic = File('${dir.path}/en_US.dic');
  try {
    await _copyAssetToFile('assets/dictionaries/en_US.aff', aff);
    await _copyAssetToFile('assets/dictionaries/en_US.dic', dic);
    await bridge.initAutocorrect(affPath: aff.path, dicPath: dic.path);
  } catch (_) {
    // Missing/unreadable dictionary -> spellcheck silently returns no
    // issues rather than crashing startup. CI fetches the dictionary
    // automatically (see .github/workflows/build.yml), so this only
    // fires on a build where that step failed.
  }

  runApp(const HypenApp());
}

class HypenApp extends StatelessWidget {
  const HypenApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'HyPen',
      theme: HypenTheme.light(),
      darkTheme: HypenTheme.dark(),
      themeMode: ThemeMode.system,
      home: const HomeScreen(),
    );
  }
}
