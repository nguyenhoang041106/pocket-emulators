/* Runs instructions on the processor core of mGBA (libmgba, MPL 2.0) and prints
 * what it did, so that our own processor can be compared with it. No game or
 * other program is involved: the instructions and the memory are random numbers.
 *
 * Input, a line for each case:  seed pc sp af bc de hl steps count byte...
 * (hexadecimal; the bytes are put at pc). Output, a line for each case:
 * the registers, the machine cycles, and every access with its cycle.
 */
#include <mgba/internal/sm83/sm83.h>
#include <stdio.h>
#include <string.h>

static uint8_t memory[0x10000];
static uint16_t changed[4096];
static uint8_t old[4096];
static int changes, cycle, trace;
static char ime;

static void put(uint16_t address, uint8_t value) {
	changed[changes] = address;
	old[changes++] = memory[address];
	memory[address] = value;
}
static uint8_t load(struct SM83Core* cpu, uint16_t address) {
	(void) cpu;
	if (trace) printf(" %d:r%04x", cycle, address);
	return memory[address];
}
static void store(struct SM83Core* cpu, uint16_t address, int8_t value) {
	(void) cpu;
	if (trace) printf(" %d:w%04x=%02x", cycle, address, (uint8_t) value);
	put(address, value);
}
static int segment(struct SM83Core* cpu, uint16_t address) { (void) cpu; (void) address; return 0; }
static void region(struct SM83Core* cpu, uint16_t address) { (void) cpu; (void) address; }
static void nothing(struct SM83Core* cpu) { (void) cpu; }
static void events(struct SM83Core* cpu) { cpu->cycles = 0; cpu->nextEvent = 0x7fffffff; }
static void interrupts(struct SM83Core* cpu, bool enable) { (void) cpu; ime = enable ? 'e' : 'd'; }
static uint16_t vector(struct SM83Core* cpu) { (void) cpu; return 0; }
static void halt(struct SM83Core* cpu) { (void) cpu; ime = 'h'; }
static void stop(struct SM83Core* cpu) { (void) cpu; ime = 's'; }
static void illegal(struct SM83Core* cpu) { (void) cpu; ime = 'x'; }
static void init(void* cpu, struct mCPUComponent* component) { (void) cpu; (void) component; }

int main(void) {
	struct SM83Core cpu;
	struct mCPUComponent master = { .init = init };
	memset(&cpu, 0, sizeof cpu);
	cpu.memory = (struct SM83Memory) { .cpuLoad8 = load, .load8 = load, .store8 = store, .currentSegment = segment, .setActiveRegion = region };
	cpu.irqh = (struct SM83InterruptHandler) { nothing, events, interrupts, vector, halt, stop, illegal };
	SM83SetComponents(&cpu, &master, 0, NULL);
	SM83Init(&cpu);
	SM83Reset(&cpu);
	uint32_t x = 2463534242u; /* the same memory as in cpu.mjs */
	for (int i = 0; i < 0x10000; i++) {
		x ^= x << 13; x ^= x >> 17; x ^= x << 5;
		memory[i] = x >> 24;
	}
	unsigned pc, sp, af, bc, de, hl, steps, count, byte;
	while (scanf("%d %x %x %x %x %x %x %x %x", &trace, &pc, &sp, &af, &bc, &de, &hl, &steps, &count) == 9) {
		for (unsigned i = 0; i < count; i++) {
			if (scanf("%x", &byte) != 1) return 1;
			put(pc + i, byte);
		}
		cpu.pc = pc; cpu.sp = sp; cpu.af = af; cpu.bc = bc; cpu.de = de; cpu.hl = hl;
		cpu.executionState = SM83_CORE_FETCH;
		cpu.irqPending = false; cpu.halted = false; cpu.cycles = 0; cpu.nextEvent = 0x7fffffff;
		cycle = 0; ime = '-';
		if (trace) printf("|");
		for (unsigned i = 0; i < steps && ime != 'h' && ime != 's' && ime != 'x'; i++) {
			do {
				SM83Tick(&cpu);
				cycle++;
			} while (cpu.executionState != SM83_CORE_FETCH && cycle < 100000);
		}
		printf("|%04x %04x %04x %04x %04x %04x %d %c\n", cpu.pc, cpu.sp, cpu.af, cpu.bc, cpu.de, cpu.hl, cycle, ime);
		while (changes) { changes--; memory[changed[changes]] = old[changes]; }
	}
	SM83Deinit(&cpu);
	return 0;
}
