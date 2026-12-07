/** @jeli/db/dist/connectors/realtime: jdb.connectors.register('realtime-connector', RealtimeConnector) */
declare class RealtimeConnector {
    constructor(options: RealtimeConnector.Options, isExistingMode?: boolean);
    options: RealtimeConnector.Options;
    events: any;
    types: any;
    start(callback?: (event: any) => void): void;
    disconnect(): void;
    joinChannel(name: string, userId: string): RealtimeConnector.SocketChannel;
    getChannel(name: string): RealtimeConnector.SocketChannel | undefined;
    createChannel(channel: { name: string; [key: string]: any }, disableSending?: boolean): RealtimeConnector.SocketChannel;
}

declare namespace RealtimeConnector {
    interface Options {
        url?: string;
        dbName?: string;
        tableName?: string | string[];
        type?: string;
        timer?: number;
        withRef?: boolean;
        payload?: any;
        maxErrorCount?: number;
        maximumTrial?: number;
        maximumEmptyResponse?: number;
        maximumSleepTimer?: number;
        heartBeatEnabled?: boolean;
        socketEnabled?: boolean;
        socketDomain?: string;
        socketRedial?: boolean;
        socketTotalRedial?: number;
        socketPingTime?: number;
        socketReconnectTime?: number;
        socketSubProtocols?: string | string[];
        [key: string]: any;
    }

    interface SocketChannel {
        events: any;
        send(data: any, type?: string, ephemeral?: boolean, notify?: boolean): void;
    }
}

export = RealtimeConnector;
export as namespace RealTimeConnector;
