# The first instructions of the computer, and the door every interrupt and request comes through.
start:  li sp, 0x80100000
        la t0, trap
        csrw mtvec, t0
        call kernel_start
        j leave
trap:   csrrw t6, mscratch, t6
        sw x1, 4(t6)
        sw x2, 8(t6)
        sw x3, 12(t6)
        sw x4, 16(t6)
        sw x5, 20(t6)
        sw x6, 24(t6)
        sw x7, 28(t6)
        sw x8, 32(t6)
        sw x9, 36(t6)
        sw x10, 40(t6)
        sw x11, 44(t6)
        sw x12, 48(t6)
        sw x13, 52(t6)
        sw x14, 56(t6)
        sw x15, 60(t6)
        sw x16, 64(t6)
        sw x17, 68(t6)
        sw x18, 72(t6)
        sw x19, 76(t6)
        sw x20, 80(t6)
        sw x21, 84(t6)
        sw x22, 88(t6)
        sw x23, 92(t6)
        sw x24, 96(t6)
        sw x25, 100(t6)
        sw x26, 104(t6)
        sw x27, 108(t6)
        sw x28, 112(t6)
        sw x29, 116(t6)
        sw x30, 120(t6)
        mv t5, t6
        csrr t6, mscratch
        sw t6, 124(t5)
        csrr t0, mepc
        sw t0, 0(t5)
        li sp, 0x80100000
        csrr a0, mcause
        csrr a1, mtval
        call kernel_trap
leave:  csrw mscratch, a0
        lw t0, 0(a0)
        csrw mepc, t0
        li t0, 0x80
        csrw mstatus, t0
        mv t6, a0
        lw x1, 4(t6)
        lw x2, 8(t6)
        lw x3, 12(t6)
        lw x4, 16(t6)
        lw x5, 20(t6)
        lw x6, 24(t6)
        lw x7, 28(t6)
        lw x8, 32(t6)
        lw x9, 36(t6)
        lw x10, 40(t6)
        lw x11, 44(t6)
        lw x12, 48(t6)
        lw x13, 52(t6)
        lw x14, 56(t6)
        lw x15, 60(t6)
        lw x16, 64(t6)
        lw x17, 68(t6)
        lw x18, 72(t6)
        lw x19, 76(t6)
        lw x20, 80(t6)
        lw x21, 84(t6)
        lw x22, 88(t6)
        lw x23, 92(t6)
        lw x24, 96(t6)
        lw x25, 100(t6)
        lw x26, 104(t6)
        lw x27, 108(t6)
        lw x28, 112(t6)
        lw x29, 116(t6)
        lw x30, 120(t6)
        lw x31, 124(t6)
        mret
sleep:  wfi
        ret
irqs_wanted: csrw mie, a0
        ret
fence_in: srli a0, a0, 2
        srli a1, a1, 2
        csrw pmpaddr0, a0
        csrw pmpaddr1, a1
        ret
came_from: csrr a0, mstatus
        srli a0, a0, 11
        andi a0, a0, 3
        ret
