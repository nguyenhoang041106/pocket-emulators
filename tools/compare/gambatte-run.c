/* The same as mgba-run.c with Gambatte (libretro-gambatte, GPL 2), another
 * well-tested emulator. It comes as a library for programs that speak the
 * interface of libretro, of which the few parts used here are written down below.
 *
 * Usage: gambatte-run GB|GBC frames file.gb... > output
 * With a file name in the variable SOUND, what is heard goes there, as pairs of
 * 16-bit numbers; its rate is written to the error output.
 */
#include <dlfcn.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define CORE "/usr/lib/x86_64-linux-gnu/libretro/gambatte_libretro.so"
enum { MAY_REPEAT = 3, SAVE_DIRECTORY = 31, SYSTEM_DIRECTORY = 9, PIXEL_FORMAT = 10, VARIABLE = 15, SYSTEM_RAM = 2 };
struct game { const char* path; const void* data; size_t size; const char* meta; };
struct variable { const char* key; const char* value; };
struct facts { unsigned sizes[4]; float aspect; double frames, rate; };

static const char* mode;
static int format; /* 0 is 1555, 1 is 8888, 2 is 565 */
static uint16_t picture[160 * 144];
static FILE* sound;

static bool answer(unsigned command, void* data) {
	if (command == MAY_REPEAT) { *(bool*) data = true; return true; }
	if (command == PIXEL_FORMAT) { format = *(int*) data; return true; }
	if (command == SYSTEM_DIRECTORY || command == SAVE_DIRECTORY) { *(const char**) data = "/tmp"; return true; }
	if (command != VARIABLE) return false;
	struct variable* variable = data;
	variable->value = !strcmp(variable->key, "gambatte_gb_hwmode") ? mode
		: !strcmp(variable->key, "gambatte_gbc_color_correction") || !strcmp(variable->key, "gambatte_gb_colorization") ? "disabled" : NULL;
	return variable->value != NULL;
}
static void show(const void* data, unsigned width, unsigned height, size_t pitch) {
	if (!data) return;
	for (unsigned y = 0; y < height && y < 144; y++) for (unsigned x = 0; x < width && x < 160; x++) {
		const uint8_t* row = (const uint8_t*) data + y * pitch;
		uint32_t c = format == 1 ? ((const uint32_t*) row)[x] : ((const uint16_t*) row)[x];
		unsigned r = format == 1 ? c >> 19 & 31 : format == 2 ? c >> 11 & 31 : c >> 10 & 31;
		unsigned g = format == 1 ? c >> 11 & 31 : format == 2 ? c >> 6 & 31 : c >> 5 & 31;
		unsigned b = format == 1 ? c >> 3 & 31 : c & 31;
		picture[y * 160 + x] = r | g << 5 | b << 10;
	}
}
static void hear(int16_t left, int16_t right) { if (sound) { fwrite(&left, 2, 1, sound); fwrite(&right, 2, 1, sound); } }
static size_t hearMany(const int16_t* data, size_t count) { if (sound) fwrite(data, 4, count, sound); return count; }
static void poll(void) {}
static int16_t press(unsigned port, unsigned device, unsigned index, unsigned id) { (void) port; (void) device; (void) index; (void) id; return 0; }

int main(int argc, char** argv) {
	if (argc < 4) return 2;
	FILE* out = fdopen(dup(1), "wb"); /* the core prints words of its own to the usual place */
	if (!out || !freopen("/dev/null", "w", stdout)) return 2;
	mode = argv[1];
	if (getenv("SOUND")) sound = fopen(getenv("SOUND"), "wb");
	void* core = dlopen(CORE, RTLD_NOW);
	if (!core) { fprintf(stderr, "%s\n", dlerror()); return 3; }
#define GET(name) void* name = dlsym(core, #name)
	GET(retro_set_environment); GET(retro_set_video_refresh); GET(retro_set_audio_sample); GET(retro_set_audio_sample_batch);
	GET(retro_set_input_poll); GET(retro_set_input_state); GET(retro_init); GET(retro_load_game); GET(retro_run);
	GET(retro_get_memory_data); GET(retro_get_memory_size); GET(retro_unload_game); GET(retro_get_system_av_info);
	((void (*)(void*)) retro_set_environment)(answer);
	((void (*)(void*)) retro_set_video_refresh)(show);
	((void (*)(void*)) retro_set_audio_sample)(hear);
	((void (*)(void*)) retro_set_audio_sample_batch)(hearMany);
	((void (*)(void*)) retro_set_input_poll)(poll);
	((void (*)(void*)) retro_set_input_state)(press);
	((void (*)(void)) retro_init)();
	for (int n = 3; n < argc; n++) {
		FILE* file = fopen(argv[n], "rb");
		if (!file) return 2;
		fseek(file, 0, SEEK_END);
		size_t size = ftell(file);
		rewind(file);
		void* rom = malloc(size);
		if (fread(rom, 1, size, file) != size) return 2;
		fclose(file);
		struct game game = { argv[n], rom, size, NULL };
		if (!((bool (*)(const struct game*)) retro_load_game)(&game)) return 4;
		struct facts facts;
		((void (*)(struct facts*)) retro_get_system_av_info)(&facts);
		if (sound) fprintf(stderr, "%f\n", facts.rate);
		for (int i = atoi(argv[2]); i > 0; i--) ((void (*)(void)) retro_run)();
		fwrite(picture, 2, 160 * 144, out);
		static uint8_t memory[0x8000];
		size_t length = ((size_t (*)(unsigned)) retro_get_memory_size)(SYSTEM_RAM);
		memset(memory, 0, sizeof memory);
		memcpy(memory, ((void* (*)(unsigned)) retro_get_memory_data)(SYSTEM_RAM), length < 0x8000 ? length : 0x8000);
		fwrite(memory, 1, 0x8000, out);
		((void (*)(void)) retro_unload_game)();
		free(rom);
	}
	fclose(out);
	return 0;
}
