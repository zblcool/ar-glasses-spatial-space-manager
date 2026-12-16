/*
 * USB enumeration for VITURE glasses on Windows (SetupAPI).
 *
 * Walks every present device in the USB enumerator and reads the vendor and
 * product IDs out of its instance ID ("USB\VID_35CA&PID_xxxx\..."), the same
 * check the macOS version makes against the IOUSB registry (usb_enum.c).
 * Composite devices list their interfaces too (...&MI_00); those repeat the
 * parent's IDs and are folded together.
 */

#include "usb_enum.h"

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <setupapi.h>
#include <stdlib.h>
#include <string.h>

#include "viture_glasses_provider.h"

/* Reads the hex number after `key` (e.g. "VID_") in an instance ID; 0 if absent. */
static int id_after(const char *id, const char *key, unsigned *out)
{
    const char *p = strstr(id, key);
    if (!p) return 0;
    char *end = NULL;
    unsigned long v = strtoul(p + strlen(key), &end, 16);
    if (end == p + strlen(key)) return 0;
    *out = (unsigned)v;
    return 1;
}

int find_viture_devices(int *pids, int max_pids)
{
    int count = 0;
    HDEVINFO set = SetupDiGetClassDevsA(NULL, "USB", NULL, DIGCF_ALLCLASSES | DIGCF_PRESENT);
    if (set == INVALID_HANDLE_VALUE) return 0;

    SP_DEVINFO_DATA info;
    info.cbSize = sizeof info;
    for (DWORD i = 0; SetupDiEnumDeviceInfo(set, i, &info); i++) {
        char id[512];
        if (!SetupDiGetDeviceInstanceIdA(set, &info, id, sizeof id, NULL)) continue;
        /* Instance IDs are upper case, but be safe. */
        for (char *c = id; *c; c++)
            if (*c >= 'a' && *c <= 'z') *c = (char)(*c - 'a' + 'A');
        unsigned vid = 0, pid = 0;
        if (!id_after(id, "VID_", &vid) || vid != VITURE_USB_VENDOR_ID) continue;
        if (!id_after(id, "PID_", &pid) || !xr_device_provider_is_product_id_valid((int)pid)) continue;
        int dup = 0;
        for (int k = 0; k < count; k++)
            if (pids[k] == (int)pid) dup = 1;
        if (!dup && count < max_pids) pids[count++] = (int)pid;
    }
    SetupDiDestroyDeviceInfoList(set);
    return count;
}

int is_device_present(int pid)
{
    int pids[16];
    int n = find_viture_devices(pids, 16);
    for (int i = 0; i < n; i++)
        if (pids[i] == pid) return 1;
    return 0;
}
