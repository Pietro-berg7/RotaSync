# RotaSync Mobile

Aplicativo móvel Expo (React Native + TypeScript + Expo Router + NativeWind v4) para vendedores em campo com catálogo offline em SQLite.

## Como executar

Na raiz do monorepo:

```bash
# Inicia o servidor Metro/Expo
make mobile

# Inicia diretamente no emulador Android
make mobile-android
```

Ou dentro de `apps/mobile`:

```bash
npm install
npm run start
npm run android
npm run ios
npm run typecheck
npm test
```

## Configuração da API (`EXPO_PUBLIC_API_URL`)

Copie `.env.example` para `.env` em `apps/mobile/.env` e ajuste o endereço da API conforme o ambiente (sem barra final e sem `/api`):

| Ambiente | Valor de `EXPO_PUBLIC_API_URL` |
| --- | --- |
| Emulador Android | `http://10.0.2.2:5000` |
| Simulador iOS | `http://localhost:5000` |
| Aparelho físico (mesma rede Wi-Fi) | `http://<IP-DA-MAQUINA>:5000` |

Caso `EXPO_PUBLIC_API_URL` não esteja definida, o app assume `http://10.0.2.2:5000` por padrão.
