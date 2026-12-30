/* Reads and writes the memory of mGBA's Game Boy (libmgba, MPL 2.0) and prints
 * what it reads, so that our own memory map and cartridges can be compared with
 * it. The "game" is a file of random numbers that memory.mjs makes up.
 *
 * Usage: mgba-memory file.gb [collection] < steps
 * A step is a line: "w address value" or "r address", in hexadecimal.
 * The output has a line for every step that reads.
 */
#include <mgba/core/core.h>
#include <mgba/core/log.h>
#include <mgba/gb/core.h>
#include <mgba/internal/gb/gb.h>
#include <mgba-util/vfs.h>
#include <stdio.h>
#include <stdlib.h>

static void quiet(struct mLogger* logger, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) logger; (void) category; (void) level; (void) format; (void) args;
}

int main(int argc, char** argv) {
	static struct mLogger logger = { .log = quiet };
	static color_t pixels[256 * 256];
	if (argc < 2) return 2;
	mLogSetDefaultLogger(&logger);
	FILE* file = fopen(argv[1], "rb");
	fseek(file, 0, SEEK_END);
	size_t size = ftell(file);
	rewind(file);
	void* rom = malloc(size);
	if (fread(rom, 1, size, file) != size) return 2;
	fclose(file);

	struct mCore* core = GBCoreCreate();
	core->init(core);
	mCoreInitConfig(core, NULL);
	mCoreConfigSetValue(&core->config, "gb.model", "DMG");
	core->loadConfig(core, &core->config);
	core->setVideoBuffer(core, pixels, 256);
	core->rtc.override = RTC_FIXED; /* no time passes for the clocks */
	core->rtc.value = 1000000;
	if (!core->loadROM(core, VFileFromConstMemory(rom, size))) return 3;
	core->reset(core);
	struct GB* gb = core->board;
	if (argc > 2) gb->memory.mbcState.mbc1.multicartStride = 4;
	fprintf(stderr, "chip %d, model %02x\n", gb->memory.mbcType, gb->model);

	char kind;
	unsigned address, value;
	while (scanf(" %c %x", &kind, &address) == 2) {
		if (kind == 'w') {
			if (scanf("%x", &value) != 1) return 4;
			core->busWrite8(core, address, value);
		} else {
			gb->memory.cartBusDecay = 0; /* the empty bus, without what was on it before */
			printf("%02x\n", core->busRead8(core, address));
		}
	}
	return 0;
}
