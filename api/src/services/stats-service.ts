import { TicketRepository } from '../repositories/ticket-repository'

export class StatsService {
  constructor(private tickets: TicketRepository) {}

  getStats() {
    return this.tickets.getStats()
  }
}

