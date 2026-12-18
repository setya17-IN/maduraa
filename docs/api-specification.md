# API Specification

Dokumen ini menjelaskan kontrak API yang saat ini tersedia di backend Maduraa.
Semua endpoint menggunakan prefix `/api/v1`. Contoh memakai `http://localhost:5000` sebagai base URL lokal.

## Format umum

- Request dan response menggunakan JSON, kecuali endpoint health dan request upload gambar produk yang menggunakan `multipart/form-data`.
- Endpoint yang ditandai **Bearer token** memerlukan header `Authorization: Bearer <token>`.
- ID kategori, produk, dan transaksi berbentuk UUID.
- Response sukses umumnya berbentuk `{ "status": "success", "message": "...", "data": ... }`.
- Response gagal berbentuk `{ "status": "error", "message": "..." }`. Detail error internal tidak dikirim ke klien.

## Health check

| Method | Endpoint  | Auth  | Fungsi               |
| ------ | --------- | ----- | -------------------- |
| GET    | `/health` | Tidak | Memeriksa server API dan koneksi database |

Health check menjalankan `SELECT 1` ke database dengan timeout 3 detik. Jika database tersedia, response `200`:

```json
{ "status": "ok", "db": "up", "timestamp": "2026-10-21T00:00:00.000Z" }
```

Jika koneksi gagal atau timeout, response `503` tanpa detail error database:

```json
{ "status": "error", "db": "down", "timestamp": "2026-10-21T00:00:00.000Z" }
```

## Authentication

| Method | Endpoint       | Auth         | Fungsi                                   |
| ------ | -------------- | ------------ | ---------------------------------------- |
| POST   | `/auth/login`  | Tidak        | Login dan memperoleh JWT                 |
| GET    | `/auth/me`     | Bearer token | Mengambil klaim pengguna dari token      |
| POST   | `/auth/logout` | Bearer token | Mencabut token di tabel `revoked_tokens` |

Akun publik tidak dapat mendaftar. Satu akun `owner` dan satu akun `cashier` diprovisikan melalui `server/src/database/seedUsers.js`, menggunakan email dan password dari environment. Seeder membuat akun yang belum ada, menyimpan password bcrypt, dan tidak mengubah password yang sudah ada kecuali dijalankan dengan `--reset-password`. Request `POST /auth/register` menghasilkan `404`.

### `POST /auth/login`

Request:

```json
{ "email": "user@example.com", "password": "password-rahasia" }
```

Response `200`:

```json
{
  "status": "success",
  "message": "Login berhasil",
  "token": "<jwt>",
  "user": {
    "id": "<uuid>",
    "name": "Nama Pengguna",
    "email": "user@example.com",
    "role": "cashier"
  }
}
```

Kredensial yang tidak cocok menghasilkan `401`. Field wajib yang kosong menghasilkan `400`. Login berhasil mengeluarkan JWT dengan klaim `id`, `email`, `role`, `iat`, `exp`, dan `jti`.
Setelah 10 percobaan login gagal dari IP yang sama dalam 15 menit, endpoint membalas `429`; login yang berhasil tidak dihitung.

### `GET /auth/me`

Response `200`:

```json
{
  "status": "success",
  "message": "Profil pengguna berhasil diambil",
  "user": {
    "id": "<uuid>",
    "email": "user@example.com",
    "role": "cashier",
    "iat": 0,
    "exp": 0,
    "jti": "<uuid>"
  }
}
```

`user` adalah klaim JWT; endpoint ini tidak mengambil ulang profil dari database.

### `GET /auth/profile`

Rute kompatibilitas untuk klien lama. Rute ini memerlukan bearer token yang sama dan
mengembalikan objek `{ "success": true, "message": "...", "user": { ... } }`.

### `POST /auth/logout`

Kirim header `Authorization: Bearer <token>` yang sedang digunakan. Response `200`:

```json
{ "status": "success", "message": "Logout berhasil" }
```

Token dicabut di tabel `revoked_tokens` dan tidak dapat digunakan kembali. Login menghasilkan token dengan ID unik (`jti`). Jalankan definisi tabel tersebut dari `docs/database_schema.sql` pada database sebelum memakai endpoint ini.

## Profil warung

| Method | Endpoint  | Auth         | Fungsi                                      |
| ------ | --------- | ------------ | ------------------------------------------- |
| GET    | `/profile` | Bearer token | Mengambil profil pengguna dan profil warung |
| PUT    | `/profile` | Owner        | Memperbarui nama owner dan informasi warung |

Sistem saat ini mengasumsikan satu warung dan satu owner. Profil owner dipakai sebagai sumber `store_name` dan `whatsapp_number` untuk akun cashier; bila terdapat lebih dari satu owner, cashier membaca profil owner dengan `created_at` paling awal.

### `GET /profile`

Role `owner` dan `cashier` dapat mengakses endpoint ini. Profil pengguna (termasuk `owner_name`, yang berasal dari kolom `profiles.name`) selalu dibaca dari database. Untuk cashier, `store_name` dan `whatsapp_number` berasal dari profil owner.

Response `200`:

```json
{
  "status": "success",
  "message": "Profil warung berhasil diambil",
  "data": {
    "id": "<uuid>",
    "owner_name": "Pemilik Warung",
    "email": "owner@example.com",
    "role": "owner",
    "store_name": "Warung Maduraa",
    "whatsapp_number": null
  }
}
```

`whatsapp_number` tetap `null` jika belum diisi. Profil pengguna atau profil owner yang tidak ditemukan menghasilkan `404`; token tidak ada/tidak valid menghasilkan `401`.

### `PUT /profile`

Hanya role `owner` yang dapat memperbarui profil. Semua field dikirim sebagai JSON:

```json
{
  "owner_name": "Pemilik Warung",
  "store_name": "Warung Maduraa",
  "whatsapp_number": "081234567890"
}
```

`owner_name` dan `store_name` wajib berupa string yang tidak kosong setelah trim dan maksimal 100 karakter. `whatsapp_number` opsional; `null` atau string kosong disimpan sebagai `null`. Jika diisi, format harus sesuai `08` diikuti 8–13 digit atau `628` diikuti 8–12 digit. Nilai string di-trim sebelum disimpan.

Response `200` menggunakan envelope umum dengan pesan `Profil warung berhasil diperbarui` dan `data` dalam bentuk yang sama seperti GET. Data respons berasal dari hasil update database. Nilai tidak valid menghasilkan `400` dengan format `{ "status": "error", "message": "<pesan yang menyebut field bermasalah>" }`. Token tidak ada/tidak valid menghasilkan `401`; role cashier menghasilkan `403`; profil owner tidak ditemukan menghasilkan `404`.

## Categories

Semua endpoint kategori memerlukan Bearer token. Membuat, mengubah, dan menghapus kategori hanya untuk role `owner`.

| Method | Endpoint          | Fungsi                                      |
| ------ | ----------------- | ------------------------------------------- |
| GET    | `/categories`     | Daftar kategori, diurutkan berdasarkan nama |
| POST   | `/categories`     | Membuat kategori                            |
| PUT    | `/categories/:id` | Mengubah nama kategori                      |
| DELETE | `/categories/:id` | Menghapus kategori                          |

Request untuk `POST` dan `PUT`:

```json
{ "name": "Minuman" }
```

Nama wajib diisi. Nama duplikat (tanpa membedakan huruf besar/kecil) menghasilkan `409`. Response daftar berisi array kategori di dalam `data`, misalnya `{ "id": "<uuid>", "name": "Minuman", "created_at": "..." }`.

## Products

Semua endpoint produk memerlukan Bearer token. Membuat, mengubah, dan menghapus produk hanya untuk role `owner`. Daftar produk dan transaksi membatasi `limit` maksimal 100.

| Method | Endpoint              | Fungsi                                        |
| ------ | --------------------- | --------------------------------------------- |
| GET    | `/products`           | Daftar produk dengan pencarian dan pagination |
| GET    | `/products/stats`     | Statistik inventaris seluruh produk           |
| GET    | `/products/:id`       | Detail produk                                 |
| POST   | `/products`           | Membuat produk                                |
| PUT    | `/products/:id`       | Mengubah field produk yang dikirim            |
| POST   | `/products/:id/image` | Mengunggah gambar produk ke cloud storage     |
| DELETE | `/products/:id`       | Menghapus produk                              |

### Daftar dan pencarian

Query opsional: `page` (default `1`), `limit` (default `20`), `search` (mencari nama, SKU, atau nama kategori), `category_id`, `status=active|inactive`, dan `low_stock=true|false`.

Contoh: `GET /products?page=1&limit=20&search=kopi&category_id=<uuid>&status=active&low_stock=true`.
Pencarian bersifat case-insensitive dan partial match. Spasi di awal/akhir diabaikan; maksimal 100 karakter. Karakter `%`, `_`, dan `\` dicari sebagai karakter biasa, bukan wildcard. `category_id` harus UUID valid. `status` hanya menerima `active` atau `inactive`; `low_stock` hanya menerima `true` atau `false`. `page` dan `limit` harus berupa bilangan positif; `limit` maksimal `100`.

Response `200` memiliki `data` berupa array produk (termasuk `category_name`) serta metadata pagination:

```json
{
  "status": "success",
  "message": "Daftar produk berhasil diambil",
  "data": [
    {
      "id": "<uuid>",
      "name": "Kopi",
      "category_id": "<uuid>",
      "category_name": "Minuman",
      "purchase_price": "1000",
      "selling_price": "1500",
      "stock": 10,
      "unit": "pcs",
      "image_url": null,
      "sku": null,
      "is_active": true,
      "min_stock": 5,
      "is_low_stock": false
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

Parameter pagination yang tidak valid menghasilkan `400` dengan format `{ "status": "error", "message": "page harus berupa bilangan positif" }` atau pesan yang sesuai untuk `limit`. Nilai `limit` di atas `100` menghasilkan `400` dengan pesan `limit maksimal 100`.

### Membuat dan mengubah produk

Request `POST /products` (nama dan `selling_price` wajib):

```json
{
  "name": "Kopi",
  "category_id": "<uuid>",
  "purchase_price": 1000,
  "selling_price": 1500,
  "stock": 10,
  "unit": "pcs",
  "image_url": null,
  "sku": "KOPI-001",
  "is_active": true,
  "min_stock": 5
}
```

Untuk `PUT`, kirim satu atau lebih field yang ingin diubah dari daftar field tersebut. Field yang tidak dikirim tidak diubah.
Nama produk di-trim dan wajib berisi 1–150 karakter. `unit`, jika dikirim, harus berupa string 1–20 karakter setelah trim (mengikuti batas kolom `products.unit` di database). `image_url`, jika dikirim, harus URL `http`/`https` yang valid atau `null`. `sku` berupa string maksimal 100 karakter, di-trim, boleh `null`, dan string kosong disimpan sebagai `null`; SKU unik tanpa membedakan huruf besar/kecil, duplikat menghasilkan `409`. `is_active` harus boolean. `min_stock` harus integer `0`–`2147483647` (default `5`), sedangkan batas maksimum `stock` adalah `2147483647`. Kategori yang UUID-nya valid tetapi tidak ada menghasilkan `400`.

### Statistik produk

`GET /products/stats` dapat diakses role `owner` dan `cashier`. Statistik mencakup seluruh produk dan tidak terpengaruh query pencarian, filter, atau pagination. `data` berisi angka: `total_products`, `low_stock_count`, `out_of_stock_count`, `inventory_value` (jumlah `stock * purchase_price`), dan `average_margin` (rata-rata sederhana per produk dari `(selling_price - purchase_price) / selling_price * 100`, hanya produk dengan `selling_price > 0`, dibulatkan dua desimal; `0` jika tidak ada data).

Definisi stok menipis berbeda menurut endpoint: `/products` dan `/products/stats` memakai `stock > 0 AND stock <= min_stock` per produk (`min_stock` default `5`); `/dashboard/stats` memakai threshold global default `10`; `/dashboard/summary` memakai `stock <= COALESCE(min_stock, 5)` dan hanya menampilkan produk aktif. Stok habis (`stock = 0`) dihitung terpisah dari stok menipis produk.

**Urutan rilis:** jalankan migrasi database terlebih dahulu, lalu merge kode backend. Jangan merge kode sebelum migrasi dijalankan.

### Mengunggah gambar produk

`POST /products/:id/image` memerlukan Bearer token dengan role `owner`. Kirim satu file pada field multipart `image`. File dibatasi 2 MB dan server hanya menerima gambar JPG/JPEG atau PNG berdasarkan signature file. Nama file di storage dibuat server.

Response `200` memakai envelope umum dan `data` berisi produk yang diperbarui, termasuk `image_url` publik:

```json
{
  "status": "success",
  "message": "Gambar produk berhasil diunggah",
  "data": {
    "id": "<uuid>",
    "name": "Kopi",
    "image_url": "https://<project>.supabase.co/storage/v1/object/public/product-images/products/<uuid>.png"
  }
}
```

File lebih dari 2 MB menghasilkan `413`; file tidak ada, format tidak didukung, atau UUID tidak valid menghasilkan `400`. Produk yang tidak ditemukan menghasilkan `404`; token tidak ada/tidak valid menghasilkan `401`, role selain `owner` menghasilkan `403`, dan kegagalan storage menghasilkan `502`.

## Transactions

Semua endpoint transaksi memerlukan Bearer token.

| Method | Endpoint            | Fungsi                                |
| ------ | ------------------- | ------------------------------------- |
| POST   | `/transactions`     | Membuat transaksi dan mengurangi stok |
| GET    | `/transactions`     | Daftar transaksi dengan pagination    |
| GET    | `/transactions/:id` | Detail transaksi beserta item         |

### Membuat transaksi

Request:

```json
{
  "items": [
    { "product_id": "<uuid>", "quantity": 2 },
    { "product_id": "<uuid>", "quantity": 1 }
  ]
}
```

`items` wajib berisi setidaknya satu item; `quantity` harus integer positif. Harga diambil dari database, total dihitung server, dan stok dikurangi dalam transaksi database. Jika produk tidak ditemukan atau stok tidak cukup, operasi dibatalkan. Response `201` berisi `data.transaction` dan `data.items`.

**Catatan integrasi:** saat ini controller tidak menerima atau menyimpan `payment_method`, meskipun kolom tersebut ada di tabel. Jangan mengandalkan field itu sampai implementasi backend diperbarui.

### Membaca transaksi

`GET /transactions` menerima query `page` (default `1`) dan `limit` (default `20`, maksimal `100`). Role `owner` dan `cashier` dapat melihat semua transaksi, termasuk transaksi yang dibuat role lain. `transactions.user_id` tetap mencatat pengguna yang membuat transaksi. Aturan yang sama berlaku untuk `GET /transactions/:id`. Response menempatkan array di `data.transactions` dan pagination di `data.pagination`.

## Dashboard dan laporan

`/dashboard/summary` dan laporan memerlukan Bearer token dan role `owner`. `/dashboard/stats` memerlukan Bearer token dan dapat diakses role `owner` maupun `cashier`.

| Method | Endpoint             | Fungsi                                                                              |
| ------ | -------------------- | ----------------------------------------------------------------------------------- |
| GET    | `/dashboard/summary` | Ringkasan omzet, transaksi, keuntungan perkiraan, produk terlaris, dan stok menipis |
| GET    | `/dashboard/stats`   | Agregat produk, stok, nilai inventaris, kategori, dan penjualan hari/bulan ini      |
| GET    | `/reports/sales`     | Ringkasan laporan penjualan dengan filter periode                                   |

Dashboard response `data` memuat `today_revenue`, `month_revenue`, `today_transactions`, `month_profit_estimate`, `top_products`, dan `low_stock_products`.

Setiap item `low_stock_products` memuat `id`, `name`, `stock`, `min_stock`, dan `unit`.

Contoh response `GET /dashboard/summary`:

```json
{
  "status": "success",
  "message": "Dashboard summary berhasil diambil",
  "data": {
    "today_revenue": 0,
    "month_revenue": 0,
    "today_transactions": 0,
    "month_profit_estimate": 0,
    "top_products": [],
    "low_stock_products": [
      {
        "id": "<uuid>",
        "name": "Kopi",
        "stock": 3,
        "min_stock": 5,
        "unit": "pcs"
      }
    ]
  }
}
```

`GET /dashboard/stats` menerima query opsional `low_stock_threshold` (default `10`, integer `0`–`1000`). Response `data` memuat `total_products`, `total_stock`, `inventory_value`, `out_of_stock`, `low_stock`, `total_categories`, `today_transactions`, `today_sales`, `month_transactions`, dan `month_sales`. Contoh berikut adalah hasil curl lokal.

Contoh response nyata dari `curl -H "Authorization: Bearer <token>" http://localhost:5000/api/v1/dashboard/stats`:

```json
{
  "status": "success",
  "message": "Statistik dashboard berhasil diambil",
  "data": {
    "total_products": 17,
    "total_stock": 340,
    "inventory_value": 5392500,
    "out_of_stock": 8,
    "low_stock": 0,
    "total_categories": 6,
    "today_transactions": 0,
    "today_sales": 0,
    "month_transactions": 0,
    "month_sales": 0
  }
}
```

Validasi threshold yang gagal membalas `400` dengan pesan `low_stock_threshold harus berupa bilangan bulat antara 0 dan 1000`. CORS membaca whitelist dari `CLIENT_URL`; beberapa origin dipisahkan koma, origin lain tidak menerima header `Access-Control-Allow-Origin`, dan request tanpa `Origin` tetap dapat dipakai oleh curl/Postman.

Laporan menerima salah satu query `type=daily`, `type=weekly`, atau `type=monthly` (default `monthly`), atau pasangan `start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`. Response `data` memuat `period`, `total_revenue`, `total_transactions`, `total_profit_estimate`, `daily_breakdown`, dan `top_products`.

## Akses berdasarkan role

| Role      | Endpoint yang dapat diakses                                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner`   | Semua endpoint, termasuk `POST/PUT/DELETE /categories`, `POST/PUT/DELETE /products`, `POST /products/:id/image`, dashboard, dan `GET /reports/sales`. |
| `cashier` | Auth (`POST /auth/login`, `GET /auth/me`, `POST /auth/logout`), baca profil warung, kategori/produk, transaksi, dan `GET /dashboard/stats`.                 |

Operasi tulis kategori/produk serta `/dashboard/summary` dan laporan yang dicoba oleh cashier dibalas `403`. Kedua role dapat membaca `/dashboard/stats` serta membaca dan membuat transaksi.

Tanpa bearer token, token invalid/kedaluwarsa, atau token yang sudah dicabut, endpoint terlindungi membalas `401`.

## Error dan status umum

| Status | Arti umum                                                                       |
| ------ | ------------------------------------------------------------------------------- |
| 400    | Input tidak valid atau field wajib tidak ada                                    |
| 201    | Resource berhasil dibuat (misalnya transaksi)                                   |
| 401    | Token tidak ada, tidak valid, kedaluwarsa, dicabut, atau kredensial login salah |
| 403    | Role tidak berhak mengakses endpoint                                            |
| 429    | Terlalu banyak percobaan login                                                  |
| 404    | Endpoint atau record tidak ditemukan; termasuk `POST /auth/register`            |
| 409    | Konflik, seperti nama kategori duplikat                                         |
| 413    | File upload melebihi batas 2 MB                                                 |
| 500    | Kesalahan server atau database                                                  |
| 502    | Penyimpanan cloud gagal memproses upload                                        |

Token tidak ada atau tidak valid menghasilkan `401`; role yang tidak diizinkan menghasilkan `403`. Error server dan database dikirim sebagai pesan umum.

## Belum tersedia

- `/auth/session` belum memiliki route. Logout tersedia melalui `/auth/logout` dan memerlukan tabel `revoked_tokens`.
- Akun `owner` dan `cashier` dibuat melalui skrip seed lokal; tidak ada registrasi publik.
- Query laporan memvalidasi jenis periode dan pasangan tanggal ISO, menolak rentang terbalik, dan tidak menerima `type` bersamaan dengan rentang tanggal.
