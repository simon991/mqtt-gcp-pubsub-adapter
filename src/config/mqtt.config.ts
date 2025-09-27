import { ConfigService } from '@nestjs/config';

export interface MqttConfig {
  tcpPort: number;
  wsPort: number;
  tlsPort: number;
  wssPort: number;
  tlsCert?: string;
  tlsKey?: string;
  allowAnonymous: boolean;
}

export const mqttConfig = (configService: ConfigService): MqttConfig => ({
  tcpPort: configService.get<number>('mqttTcpPort', 1883),
  wsPort: configService.get<number>('mqttWsPort', 8080),
  tlsPort: configService.get<number>('mqttTlsPort', 8883),
  wssPort: configService.get<number>('mqttWssPort', 8443),
  tlsCert: configService.get<string>('MQTT_TLS_CERT'),
  tlsKey: configService.get<string>('MQTT_TLS_KEY'),
  allowAnonymous: false, // Always require authentication
});