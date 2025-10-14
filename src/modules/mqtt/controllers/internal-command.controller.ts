import { Body, Controller, HttpCode, HttpException, HttpStatus, Logger, Post } from '@nestjs/common';
import { QoS } from 'rmqtt-js';
import { InternalCommandDto } from '../dto/internal-command.dto';
import { MqttBrokerService } from '../services/mqtt-broker.service';
import { createCommandTopic } from '../constants/mqtt-topics.constant';

@Controller('internal')
export class InternalCommandController {
  private readonly logger = new Logger(InternalCommandController.name);

  constructor(private readonly mqttBroker: MqttBrokerService) {}

  @Post('command')
  @HttpCode(HttpStatus.ACCEPTED)
  async forwardCommand(@Body() command: InternalCommandDto): Promise<{ status: string }> {
    if (!this.mqttBroker.isRunning) {
      throw new HttpException('MQTT broker unavailable', HttpStatus.SERVICE_UNAVAILABLE);
    }

    const payload = this.decodePayload(command.payloadBase64);
    const topic = createCommandTopic(command.deviceName);
    const qos = this.normalizeQos(command.qos);
    const retain = Boolean(command.retain);

    try {
      await this.mqttBroker.publishMessage(topic, payload, { qos, retain });
      this.logger.debug(
        `Forwarded internal command ${command.commandId ?? 'unknown'} to topic ${topic} (username=${command.deviceUsername})`,
      );
      return { status: 'accepted' };
    } catch (error) {
      this.logger.error(
        `Failed to publish internal command ${command.commandId ?? 'unknown'} to ${topic}: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw new HttpException('Failed to publish command', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  private normalizeQos(qos?: number): QoS {
    if (qos === undefined || qos === null) {
      return QoS.AtLeastOnce;
    }

    if ([QoS.AtMostOnce, QoS.AtLeastOnce, QoS.ExactlyOnce].includes(qos as QoS)) {
      return qos as QoS;
    }

    return QoS.AtLeastOnce;
  }

  private decodePayload(payloadBase64: string): Buffer {
    try {
      const sanitized = payloadBase64.replace(/\s+/g, '');
      const buffer = Buffer.from(sanitized, 'base64');

      if (sanitized.length > 0 && buffer.length === 0) {
        throw new Error('Decoded payload empty');
      }

      return buffer;
    } catch (error) {
      this.logger.warn(`Invalid base64 payload supplied to internal command endpoint: ${(error as Error).message}`);
      throw new HttpException('Invalid payload', HttpStatus.BAD_REQUEST);
    }
  }
}
