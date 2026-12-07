/** @jeli/db/dist/connectors/scheduler */
declare class Scheduler {
    constructor(appName: string);
    retrieveSavedSchedulers(): void;
    addToQueue(payload: any, url: string): void;
    scheduler(when: number | string, payload: any, url: string): void;
    checkScheduler(): void;
    push(): void;
    destroyScheduler(): void;
    listenForReload(): void;
}

export = Scheduler;
export as namespace SchedulerConnector;
