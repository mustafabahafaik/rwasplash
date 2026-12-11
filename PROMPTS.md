# Claude Code promptlari (sirayla)

Her seferinde:
1. PowerShell ac
2. `cd $HOME\rwa-savings`
3. `claude`
4. Asagidaki siradaki promptu yapistir. Claude Code CLAUDE.md dosyasini kendisi okur.

Bir prompt bitmeden digerine gecme. Takilirsan Claude Code'un son mesajini sohbete yapistir.

---

## Prompt 1 - Testnet kurulumu + GitHub (11 Aralik)

```
CLAUDE.md'yi oku. Sonra:
1) scripts\deploy-testnet.ps1'i calistirarak mock kontratlari testnet'e kur. Hata cikarsa sebebini bul, duzelt, tekrar calistir.
2) web\.env.local'in doldugunu kontrol et; web klasorunde npm run dev ile http://localhost:3000'de NAV'in ($1.0700) gorundugunu dogrula.
3) Repoda git yoksa git init yap, .gitignore'un web\.env.local ve .stellar'i disarida biraktigindan emin ol, ilk commit'i at.
4) GitHub'da mustafabahafaik hesabinda public "rwa-savings" reposu olustur ve push et (gh CLI varsa onunla; yoksa bana adim adim ne yapmam gerektigini yaz).
Sonunda kisaca ne yaptigini ve kontrat adreslerini yaz.
```

## Prompt 2 - Kasa kontrati, Must kismi (11-12 Aralik)

```
CLAUDE.md'deki "Vault spec" bolumune gore contracts/vault adinda yeni bir Soroban kontrati olustur ve workspace'e ekle. Bu adimda SADECE "Must" kismini yap: constructor, SEP-41 pay token'i, total_assets, sync_nav ve tum NAV korumalari, deposit, rebalance, withdraw_instant (ucret + gunluk ve kisi basi tavan), ExitOnly modu, demo derlemesinde mock_etherfuse.now() saati, event'ler.
Once OpenZeppelin stellar-contracts vault eklentisinde total_assets override edilebiliyor mu en fazla 45 dakika arastir; olmuyorsa OZ formulunu kendi math.rs dosyanda uygula.
Testlerde mock_etherfuse'u da register et. CLAUDE.md'deki 9 numarali invaryanti (NAV 1.31 reddedilir, 30 gunluk demo_advance kabul edilir) mutlaka test et.
cargo test ve cargo test --features demo ikisi de gecene kadar duzelt. Kod yazmaya baslamadan once bana 10 maddelik kisa bir plan goster ve onay bekle.
```

## Prompt 3 - Kasayi deploy et + /app sayfasi (12-13 Aralik)

```
CLAUDE.md'yi oku. scripts\deploy-testnet.ps1'e vault deploy adimlarini ekle (constructor argumanlari, treasury ve guardian icin yeni identity'ler), vault id'yi web\.env.local'e NEXT_PUBLIC_VAULT_ID olarak yaz ve script'i calistir.
Sonra stellar contract bindings typescript ile vault ve mock_etherfuse icin TS binding uret ve web'e ekle.
web'de /app sayfasini yap: Stellar Wallets Kit ile Freighter baglantisi (testnet), USDC bakiyesi, pay degeri ($ cinsinden), deposit formu, aninda cekim formu ve bugun kalan cekim tavani. Landing sayfasindaki "Start" butonu /app'e gitsin.
Freighter ile testnet'te uctan uca deposit ve aninda cekim yapilabildigini dogrula.
```

## Prompt 4 - Demo butonlari + saldiri sahnesi (13 Aralik)

```
CLAUDE.md'deki "Demo controls" kismini yap: /app'e "+7 gun" ve "+30 gun" butonlari ekle. Bunlar Next.js route handler'da (sunucu tarafi) web\.env.local'deki DEMO_ADMIN_SECRET ile mock_etherfuse.demo_advance cagirip ardindan vault.sync_nav cagirsin.
Bir de "Attack" butonu ekle: NAV_UPDATER_SECRET ile mock_etherfuse'a NAV 1.31 gondersin, sonra vault.sync_nav'i cagirsin ve ekranda NavRejected olayini ve explorer linkini gostersin.
Gizli anahtarlar sadece sunucuda kalsin, istemci koduna asla girmesin; .env.local gitignore'da olsun. deploy script'i bu anahtarlari .env.local'e yazsin (stellar keys show ile).
```

## Prompt 5 - Kuyruk, oduller, buy_ustry (14-15 Aralik)

```
CLAUDE.md'ye gore vault'a "Should" ozelliklerini ekle: cekim kuyrugu (request_withdraw, process_queue, claim; odeme = min(talep ani, yerlesim ani) degeri), guardian pause (kuyrugu asla durduramaz), performans ucreti, odul havuzu (fund_epoch, rewardPerShare, claim_rewards, 90 gun vesting, erken cekimde acilmayan kismin yanmasi), buy_ustry.
Her biri icin testleri ve CLAUDE.md'deki invaryantlari ekle; zaman kalirsa proptest ile. Tum testler gecince yeniden deploy et.
Frontend'e kuyruk listesi, odul/vesting cubugu ve bir sponsor icin "Fund campaign" butonu (demo, sunucu tarafi) ekle.
```

## Prompt 6 - 15 Aralik KAPI testi

```
Tum akisi temiz bir tarayicida bastan sona test et ve bir kontrol listesi olarak raporla: Freighter baglan -> 100 USDC deposit -> "+30 gun" -> bakiye ve vesting artti mi -> aninda cekim -> "Attack" reddedildi mi -> kuyruk cekimi. Calismayan her adim icin hatayi ve duzeltmeyi yaz, duzelt.
```

## Prompt 7 - Passkey denemesi (en fazla 3 saat, 15-16 Aralik)

```
CLAUDE.md'deki passkey denemesini yap: smart-account-kit veya passkey-kit ile passkey cuzdan olustur ve OpenZeppelin Channels testnet relayer'i uzerinden ucreti sponsorlu bir vault.deposit ve bir withdraw_instant gonder. 3 saatte calismazsa birak, Freighter yolunda kal ve README'ye kisa bir not dus. Calisirsa /app'e "Sign in with passkey" secenegi olarak ekle, Freighter'i yedek olarak tut.
```

## Prompt 8 - Kullanim paneli + ekonomi (16 Aralik)

```
CLAUDE.md'ye gore /usage sayfasini yap: vault'taki USTRY, buy_ustry sayisi ve hacmi (RPC getEvents). Dead Capital Meter'i canli okumayi dene (Horizon), olmazsa snapshot'ta kalsin ve "snapshot" rozeti gostersin.
Ekonomi tablosu ve bot ROI tablosunu CLAUDE.md'deki rakamlarla statik bir bolum olarak ekle. Tum arayuzu tutarli ve sade hale getir. 17 Aralik'ta ozellik dondurma var, yeni ozellik ekleme.
```

## Prompt 9 - README ve teslim (18-19 Aralik)

```
README.md'yi CLAUDE.md'deki "README must include" listesine gore teslim icin tamamla (Ingilizce): tek cumle ozet, problem rakamlari ve tarihleri, video linki icin yer, mermaid mimari diyagrami, kullanilan Stellar araclari, testnet kontrat adresleri ve stellar.expert linkleri, nasil calistirilir, neyin mock oldugu, Security Considerations ve Compliance & Assumptions (taslaklar CLAUDE.md'de), yol haritasi, ekip.
cargo test'in gectigini, repoda gizli anahtar olmadigini (git log dahil) kontrol et, v1.0 tag'i at ve push et.
```
