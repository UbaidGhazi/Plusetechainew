# Deskavo ko AWS par chalana

Ek chhota server website, API aur phone agent teeno chalata hai. Database Supabase par rehta hai, dono North Virginia (`us-east-1`) mein.

```
Visitor / phone call ──► https://app.deskavo.ca ──► Caddy (HTTPS) ──► website ki files
                                                              └──► Deskavo API ──► Supabase
```

**Shuru karne se pehle:** CEO ki haan (kharcha aur live tabdeeli), `deskavo.ca` ke DNS ka access, aur naya code GitHub par push ho.

## Kharcha (24 December 2026 ko dekha)

| Cheez | Mahana |
|---|---|
| Server `t3.small` (US$0.0209 per hour) | ~US$15.3 |
| Public IP address (US$0.005 per hour) | ~US$3.7 |
| Disk 30 GB | ~US$2.4 (andaza, AWS par dekh lein) |
| **Total** | **~US$21**, tax aur zyada traffic alag |

## 1. Server banayein (AWS Console)

1. Upar right side par region **US East (N. Virginia)** chunein.
2. **EC2 → Launch instance**:
   - Name: `deskavo`
   - Image: **Ubuntu Server 24.04 LTS**, 64-bit (x86)
   - Instance type: `t3.small`
   - Key pair: **Proceed without a key pair** (hum browser se connect karenge)
   - Storage: 30 GiB, gp3
3. **Network settings → Edit**, naya security group:

   | Type | Source |
   |---|---|
   | HTTPS (443) | Anywhere |
   | HTTP (80) | Anywhere (sirf certificate aur HTTPS par bhejne ke liye) |
   | SSH (22) | Custom → prefix list `com.amazonaws.us-east-1.ec2-instance-connect` |

   SSH ko "Anywhere" na rakhein. Port 3001 na kholein.
4. **Launch instance**. Yahan se kharcha shuru hota hai.
5. **Elastic IPs → Allocate**, phir **Associate** karke `deskavo` server se jorein, taake pata na badle.

## 2. Domain (Canspace)

`deskavo.ca` ke DNS mein ek record: **Type** `A`, **Name** `app`, **Value** Elastic IP. Purane records na chherein.

## 3. Server tayyar karein

EC2 → server chunein → **Connect → EC2 Instance Connect → Connect**. Jo kaali screen khule us mein:

```bash
git clone --depth 1 https://github.com/UbaidGhazi/Plusetechainew.git ~/deskavo
sudo bash ~/deskavo/deploy/aws/setup.sh app.deskavo.ca
```

## 4. Keys dalein

```bash
sudo nano /etc/deskavo/api.env
```

Khali lines mein apne computer ki `.env` se values dalein. Save: `Ctrl+O`, `Enter`, phir `Ctrl+X`. Ye file sirf server par rehti hai: GitHub, chat ya screenshot mein kabhi nahi.

## 5. Online karein

```bash
sudo bash ~/deskavo/deploy/aws/update.sh
```

Kuch minute lagte hain. Aakhir mein `Online: https://app.deskavo.ca` aana chahiye.

## 6. Check karein

- [ ] `https://app.deskavo.ca` khulti hai, tala (lock) nazar aata hai
- [ ] Admin login, aur QR scan karke two-step on (server par ye zaroori hai)
- [ ] Demo form bharein (farzi naam, `555-01xx` number): lead admin mein aur email mein aaye
- [ ] Website chat jawab de
- [ ] Admin → Voice agent se browser wali test call

**Phone number sab se aakhir mein, alag manzoori ke saath:** Telnyx → TeXML app → Voice URL `https://app.deskavo.ca/api/voice/telnyx/incoming`, method POST. Pehle purana URL likh kar rakh lein. Phir do phones se test karein: jawab, transfer, aur jab koi transfer na uthaye.

**Computer wali app ko live database se hata dein:** apni `.env` mein `DATABASE_URL` khali karein. Warna dono jagah se kaam chalega, aur kisi lead ki email server ke bajaye computer par file ban kar reh sakti hai.

## Rozmarra

| Kaam | Command |
|---|---|
| Naya code online karna | `sudo bash /opt/deskavo/current/deploy/aws/update.sh` |
| Purana version wapas lana | `sudo bash /opt/deskavo/current/deploy/aws/update.sh <commit>` |
| Chal raha hai? | `systemctl status deskavo-api --no-pager` |
| Aakhri messages | `sudo journalctl -u deskavo-api -n 50 --no-pager` |
| Keys badalne ke baad | `sudo systemctl restart deskavo-api` |
| Public launch (Google ko ijazat) | `LAUNCH=yes sudo -E bash /opt/deskavo/current/deploy/aws/update.sh` |

- Update ya restart **chalti hui calls kaat deta hai**, is liye tab karein jab koi call na ho.
- Naya version na chale to purana khud wapas aa jata hai. Database ki tabdeeliyan wapas nahi hotin.
- API crash ho ya server restart ho to Deskavo khud dobara chalti hai.

## Is mein kya nahi hai

- **WhatsApp agent:** test version hai aur ek phone se link hota hai. Alag faisla.
- **Khabar jab site band ho:** abhi koi alert nahi. Launch se pehle ek uptime check lagana chahiye.
- **Backup:** database ka backup Supabase ke zimme hai. Server par koi data nahi, woh dobara ban sakta hai.
